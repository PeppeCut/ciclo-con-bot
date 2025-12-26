/**
 * Cycle Trading Bot - CORRECTED EXIT STRATEGY
 * 
 * LONG RULES (from Index cycles):
 * 1. SL: Close if candle closes BELOW the local min of the index cycle
 * 2. TP1: At 50% of avg pump (last 10 index cycles) → close 60%, move SL to BE
 * 3. TP2: At 1% account profit → close remaining 40%
 * 
 * SHORT RULES (from Inverse cycles):
 * 1. SL: Close if candle closes ABOVE the local max of the inverse cycle
 * 2. TP1: At 50% of avg drop (last 10 inverse cycles) → close 60%, move SL to BE
 * 3. TP2: At 1% account profit → close remaining 40%
 */
class CycleTradingBot {
    constructor() {
        // Configuration
        this.startingBalance = 1000;
        this.leverage = 20;
        this.capitalPercentage = 20;
        this.feesEnabled = false;
        this.takerFeePercent = 0.04;

        // Exit Strategy Config
        this.tp1AvgPercent = 50;     // TP1 at 50% of avg cycle move
        this.tp1CloseFraction = 0.6; // Close 60% at TP1
        this.tp2AccountPercent = 1;  // TP2 at 1% account profit

        // State
        this.currentBalance = this.startingBalance;
        this.trades = [];
        this.openPosition = null;
        this.equityCurve = [];

        // Cycle averages (last 10)
        this.avgIndexPump = 0;
        this.avgInverseDrop = 0;

        // Stats
        this.totalPnL = 0;
        this.totalFees = 0;
        this.winCount = 0;
        this.lossCount = 0;
    }

    updateConfig(config) {
        if (config.startingBalance !== undefined) {
            this.startingBalance = parseFloat(config.startingBalance);
            if (this.trades.length === 0) {
                this.currentBalance = this.startingBalance;
            }
        }
        if (config.leverage !== undefined) {
            this.leverage = parseFloat(config.leverage);
        }
        if (config.capitalPercentage !== undefined) {
            this.capitalPercentage = parseFloat(config.capitalPercentage);
        }
        if (config.feesEnabled !== undefined) {
            this.feesEnabled = config.feesEnabled;
        }
        // Exit strategy config
        if (config.tp1AvgPercent !== undefined) {
            this.tp1AvgPercent = parseFloat(config.tp1AvgPercent);
        }
        if (config.tp1CloseFraction !== undefined) {
            this.tp1CloseFraction = parseFloat(config.tp1CloseFraction) / 100; // Convert % to fraction
        }
        if (config.tp2AccountPercent !== undefined) {
            this.tp2AccountPercent = parseFloat(config.tp2AccountPercent);
        }
    }

    reset() {
        this.currentBalance = this.startingBalance;
        this.trades = [];
        this.openPosition = null;
        this.equityCurve = [];
        this.avgIndexPump = 0;
        this.avgInverseDrop = 0;
        this.totalPnL = 0;
        this.totalFees = 0;
        this.winCount = 0;
        this.lossCount = 0;
    }

    /**
     * Calculate average pump of LAST 10 index cycles (for LONG TP1)
     */
    calculateAvgIndexPump(candles, indexCycles) {
        const last10 = indexCycles.slice(-10);
        if (last10.length === 0) return 0;

        let total = 0;
        last10.forEach(cycle => {
            const minPrice = candles[cycle.startIndex].low;  // Valley
            const maxPrice = candles[cycle.endIndex].high;   // Peak
            total += ((maxPrice - minPrice) / minPrice) * 100;
        });
        return total / last10.length;
    }

    /**
     * Calculate average drop of LAST 10 inverse cycles (for SHORT TP1)
     */
    calculateAvgInverseDrop(candles, inverseCycles) {
        const last10 = inverseCycles.slice(-10);
        if (last10.length === 0) return 0;

        let total = 0;
        last10.forEach(cycle => {
            const maxPrice = candles[cycle.startIndex].high; // Peak
            const minPrice = candles[cycle.endIndex].low;    // Valley
            total += ((maxPrice - minPrice) / maxPrice) * 100;
        });
        return total / last10.length;
    }

    /**
     * Main processing
     */
    processAllCandles(candles, indexCycles, inverseCycles, momentumValues = []) {
        this.reset();

        // Calculate averages from last 10 cycles
        this.avgIndexPump = this.calculateAvgIndexPump(candles, indexCycles);
        this.avgInverseDrop = this.calculateAvgInverseDrop(candles, inverseCycles);

        // Build entry signals
        const signals = new Map();

        // Index Cycles (inverted type) → LONG
        indexCycles.forEach(cycle => {
            const firstClose = cycle.firstPotentialEnd !== undefined ? cycle.firstPotentialEnd : cycle.endIndex;
            const entryIdx = firstClose + 1;
            if (entryIdx < candles.length) {
                if (!signals.has(entryIdx)) signals.set(entryIdx, []);
                signals.get(entryIdx).push({
                    type: 'LONG',
                    cycle,
                    // SL at local min of index cycle
                    slPrice: candles[cycle.startIndex].low
                });
            }
        });

        // Inverse Cycles (normal type) → SHORT
        inverseCycles.forEach(cycle => {
            const firstClose = cycle.firstPotentialEnd !== undefined ? cycle.firstPotentialEnd : cycle.endIndex;
            const entryIdx = firstClose + 1;
            if (entryIdx < candles.length) {
                if (!signals.has(entryIdx)) signals.set(entryIdx, []);
                signals.get(entryIdx).push({
                    type: 'SHORT',
                    cycle,
                    // SL at local max of inverse cycle
                    slPrice: candles[cycle.startIndex].high
                });
            }
        });

        // Process candles
        for (let i = 0; i < candles.length; i++) {
            const candle = candles[i];

            // Check exits
            if (this.openPosition) {
                const exitTriggered = this.checkAdvancedExit(candle, i);
                if (exitTriggered && !this.openPosition) {
                    this.equityCurve.push({ index: i, balance: this.currentBalance });
                }
            }

            // Check new entries
            if (signals.has(i)) {
                const sigs = signals.get(i);
                for (const sig of sigs) {
                    // Close opposite position
                    if (this.openPosition && this.openPosition.type !== sig.type) {
                        this.closePosition(candle.open, i, 'opposite_signal');
                        this.equityCurve.push({ index: i, balance: this.currentBalance });
                    }

                    // Open new position
                    if (!this.openPosition) {
                        this.openTrade(sig.type, candle.open, i, sig.slPrice);
                        this.equityCurve.push({ index: i, balance: this.currentBalance });
                    }
                    break;
                }
            }
        }

        // Close remaining
        if (this.openPosition && candles.length > 0) {
            this.closePosition(candles[candles.length - 1].close, candles.length - 1, 'end_of_data');
        }
    }

    openTrade(type, price, index, slPrice) {
        const capitalUsed = this.currentBalance * (this.capitalPercentage / 100);
        const positionSize = (capitalUsed * this.leverage) / price;

        this.openPosition = {
            type,
            entryPrice: price,
            entryIndex: index,
            positionSize,
            capitalUsed,
            slPrice: slPrice,          // Original SL at cycle extremum
            partialClosed: false,
            breakEvenActive: false,
            initialCapital: capitalUsed,
            initialSize: positionSize
        };
    }

    checkAdvancedExit(candle, index) {
        if (!this.openPosition) return false;
        const pos = this.openPosition;

        // === LONG EXIT ===
        if (pos.type === 'LONG') {
            // 1. SL: Candle closes below the local min of the index cycle
            if (candle.close < pos.slPrice && !pos.breakEvenActive) {
                this.closePosition(candle.close, index, 'sl_cycle_min');
                return true;
            }

            // Break-even SL check
            if (pos.breakEvenActive && candle.close <= pos.entryPrice) {
                this.closePosition(candle.close, index, 'break_even');
                return true;
            }

            // Calculate current pump %
            const currentPump = ((candle.close - pos.entryPrice) / pos.entryPrice) * 100;

            // 2. TP1: At X% of avg pump → close Y%, move to BE
            const tp1Target = this.avgIndexPump * (this.tp1AvgPercent / 100);
            if (!pos.partialClosed && currentPump >= tp1Target && tp1Target > 0) {
                this.closePartial(candle.close, index, this.tp1CloseFraction, 'tp1_partial');
                pos.partialClosed = true;
                pos.breakEvenActive = true;
                return true;
            }

            // 3. TP2: Remaining profit >= X% of account
            if (pos.partialClosed) {
                const remainingPnL = ((candle.close - pos.entryPrice) / pos.entryPrice) * pos.capitalUsed * this.leverage;
                const tp2Target = this.startingBalance * (this.tp2AccountPercent / 100);
                if (remainingPnL >= tp2Target) {
                    this.closePosition(candle.close, index, 'tp2_account');
                    return true;
                }
            }
        }

        // === SHORT EXIT ===
        if (pos.type === 'SHORT') {
            // 1. SL: Candle closes above the local max of the inverse cycle
            if (candle.close > pos.slPrice && !pos.breakEvenActive) {
                this.closePosition(candle.close, index, 'sl_cycle_max');
                return true;
            }

            // Break-even SL check
            if (pos.breakEvenActive && candle.close >= pos.entryPrice) {
                this.closePosition(candle.close, index, 'break_even');
                return true;
            }

            // Calculate current drop %
            const currentDrop = ((pos.entryPrice - candle.close) / pos.entryPrice) * 100;

            // 2. TP1: At X% of avg drop → close Y%, move to BE
            const tp1Target = this.avgInverseDrop * (this.tp1AvgPercent / 100);
            if (!pos.partialClosed && currentDrop >= tp1Target && tp1Target > 0) {
                this.closePartial(candle.close, index, this.tp1CloseFraction, 'tp1_partial');
                pos.partialClosed = true;
                pos.breakEvenActive = true;
                return true;
            }

            // 3. TP2: Remaining profit >= X% of account
            if (pos.partialClosed) {
                const remainingPnL = ((pos.entryPrice - candle.close) / pos.entryPrice) * pos.capitalUsed * this.leverage;
                const tp2Target = this.startingBalance * (this.tp2AccountPercent / 100);
                if (remainingPnL >= tp2Target) {
                    this.closePosition(candle.close, index, 'tp2_account');
                    return true;
                }
            }
        }

        return false;
    }

    closePartial(exitPrice, index, fraction, reason) {
        if (!this.openPosition) return;
        const pos = this.openPosition;

        const closedCapital = pos.capitalUsed * fraction;
        const closedSize = pos.positionSize * fraction;

        let priceDiff = pos.type === 'LONG'
            ? exitPrice - pos.entryPrice
            : pos.entryPrice - exitPrice;

        let pnl = (priceDiff / pos.entryPrice) * closedCapital * this.leverage;

        if (this.feesEnabled) {
            const fees = closedCapital * this.leverage * (this.takerFeePercent / 100) * 2;
            pnl -= fees;
            this.totalFees += fees;
        }

        this.currentBalance += pnl;
        this.totalPnL += pnl;
        if (pnl > 0) this.winCount++; else this.lossCount++;

        this.trades.push({
            type: pos.type,
            entryPrice: pos.entryPrice,
            exitPrice,
            entryIndex: pos.entryIndex,
            exitIndex: index,
            pnl,
            pnlPercent: (priceDiff / pos.entryPrice) * 100 * this.leverage,
            reason,
            balanceAfter: this.currentBalance,
            partial: true,
            fraction
        });

        pos.capitalUsed -= closedCapital;
        pos.positionSize -= closedSize;
    }

    closePosition(exitPrice, index, reason) {
        if (!this.openPosition) return;
        const pos = this.openPosition;

        let priceDiff = pos.type === 'LONG'
            ? exitPrice - pos.entryPrice
            : pos.entryPrice - exitPrice;

        let pnl = (priceDiff / pos.entryPrice) * pos.capitalUsed * this.leverage;

        if (this.feesEnabled) {
            const fees = pos.capitalUsed * this.leverage * (this.takerFeePercent / 100) * 2;
            pnl -= fees;
            this.totalFees += fees;
        }

        this.currentBalance += pnl;
        this.totalPnL += pnl;
        if (pnl > 0) this.winCount++; else this.lossCount++;

        this.trades.push({
            type: pos.type,
            entryPrice: pos.entryPrice,
            exitPrice,
            entryIndex: pos.entryIndex,
            exitIndex: index,
            pnl,
            pnlPercent: (priceDiff / pos.entryPrice) * 100 * this.leverage,
            reason,
            balanceAfter: this.currentBalance
        });

        this.openPosition = null;
    }

    getStats() {
        const totalTrades = this.winCount + this.lossCount;
        return {
            currentBalance: this.currentBalance,
            totalPnL: this.totalPnL,
            pnlPercent: ((this.currentBalance - this.startingBalance) / this.startingBalance) * 100,
            totalTrades,
            wins: this.winCount,
            losses: this.lossCount,
            winRate: totalTrades > 0 ? (this.winCount / totalTrades) * 100 : 0,
            openPosition: this.openPosition,
            avgIndexPump: this.avgIndexPump,
            avgInverseDrop: this.avgInverseDrop
        };
    }

    getEquityCurve() { return this.equityCurve; }
    getTrades() { return this.trades; }
}
