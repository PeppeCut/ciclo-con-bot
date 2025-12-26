// Application state
let chart;
let cycleDetector;
let cycleMomentum;
let cycleBot;
let currentSymbol = 'SUIUSDT';
let currentTimeframe = '1m';
let isLoading = false;
let currentManualCycle = null; // {startIndex, endIndex}



// Timeframe mapping for Binance API
const timeframeMap = {
    '1m': '1m',
    '5m': '5m',
    '15m': '15m',
    '30m': '30m',
    '1h': '1h',
    '4h': '4h',
    '1d': '1d'
};

// Initialize application
document.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('chart-canvas');
    chart = new CandlestickChart(canvas);
    cycleDetector = new CycleDetector();
    cycleMomentum = new CycleSwingMomentum();
    cycleBot = new CycleTradingBot();

    setupEventListeners();
    setupBotWidget();
    loadChartData();

    // Auto-refresh every 5 seconds
    setInterval(() => {
        loadChartData(true);
    }, 5000);
});

function setupEventListeners() {
    // Cryptocurrency selector
    const cryptoSelect = document.getElementById('crypto-select');
    cryptoSelect.addEventListener('change', (e) => {
        currentSymbol = e.target.value;
        loadChartData();
    });

    // Timeframe buttons
    const tfButtons = document.querySelectorAll('.tf-btn');
    tfButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            tfButtons.forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            currentTimeframe = e.target.dataset.timeframe;
            loadChartData();
        });
    });

    // Reset button
    document.getElementById('reset-btn').addEventListener('click', () => {
        chart.reset();
    });

    // Refresh button
    document.getElementById('refresh-btn').addEventListener('click', () => {
        loadChartData();
    });

    // Vertical Scale Slider
    const vScaleSlider = document.getElementById('v-scale');
    const vScaleValue = document.getElementById('v-scale-value');
    vScaleSlider.addEventListener('input', (e) => {
        const value = parseInt(e.target.value);
        vScaleValue.textContent = value + '%';
        chart.verticalZoom = value / 100;
        chart.render();
    });

    // Cycle Indicator Controls
    const updateConfig = () => {
        chart.updateConfig({
            showLabels: document.getElementById('show-labels').checked,
            showParabola: document.getElementById('show-parabola').checked,
            showMin: document.getElementById('show-min').checked,
            showProjections: document.getElementById('show-projections').checked
        });
    };

    // Initialize Config
    updateConfig();

    document.getElementById('show-labels').addEventListener('change', updateConfig);
    document.getElementById('show-parabola').addEventListener('change', updateConfig);
    document.getElementById('show-min').addEventListener('change', updateConfig);

    // Momentum Rule Toggle
    document.getElementById('use-momentum-rule').addEventListener('change', () => {
        loadChartData(); // Re-run detection
    });



    // Stats Window removed - no longer using makeDraggable

    // Projections Toggle
    // Projections Toggle
    document.getElementById('show-projections').addEventListener('change', updateConfig);

    // Inverse Cycles Toggle

    document.getElementById('show-index-cycles').addEventListener('change', () => {
        loadChartData();
    });
    document.getElementById('show-inverse-cycles').addEventListener('change', () => {
        loadChartData();
    });

    // Priority 24 Bars Toggle
    document.getElementById('priority-24-bars').addEventListener('change', () => {
        loadChartData();
    });

    // Custom Cycle Range - always use the visible inputs
    document.getElementById('custom-min').addEventListener('change', () => loadChartData());
    document.getElementById('custom-max').addEventListener('change', () => loadChartData());

    // Momentum Parameters
    const momInputs = ['mom-cycs', 'mom-lbl', 'mom-lbr', 'mom-min', 'mom-max'];
    momInputs.forEach(id => {
        document.getElementById(id).addEventListener('change', () => loadChartData());
    });

    // Manual Cycle Controls
    const manualBtn = document.getElementById('manual-mode-btn');
    const clearManualBtn = document.getElementById('clear-manual-btn');

    manualBtn.addEventListener('click', () => {
        chart.manualMode = true;
        chart.manualPoints = [];
        chart.canvas.style.cursor = 'crosshair';
        // Visual feedback?
        manualBtn.textContent = 'Click Start & End...';
        setTimeout(() => manualBtn.textContent = 'Set Manual', 2000);
    });

    clearManualBtn.addEventListener('click', () => {
        currentManualCycle = null;
        chart.manualPoints = [];
        loadChartData();
    });

    // Chart Callback
    chart.onManualCycleComplete = (startPoint, endPoint) => {
        currentManualCycle = {
            startIndex: startPoint.index,
            endIndex: endPoint.index
        };
        console.log('Manual Cycle Set:', currentManualCycle);
        loadChartData();
    };
}

function makeDraggable(element) {
    let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
    const header = document.getElementById(element.id + "header") || element.querySelector('.window-header');

    if (header) {
        // if present, the header is where you move the DIV from:
        header.onmousedown = dragMouseDown;
    } else {
        // otherwise, move the DIV from anywhere inside the DIV:
        element.onmousedown = dragMouseDown;
    }

    function dragMouseDown(e) {
        e = e || window.event;
        // Skip drag if clicking on input, label, select, or checkbox
        const tag = e.target.tagName.toUpperCase();
        if (tag === 'INPUT' || tag === 'LABEL' || tag === 'SELECT' || tag === 'SPAN') {
            return; // Let input handle the event normally
        }
        e.preventDefault();
        // get the mouse cursor position at startup:
        pos3 = e.clientX;
        pos4 = e.clientY;
        document.onmouseup = closeDragElement;
        // call a function whenever the cursor moves:
        document.onmousemove = elementDrag;
    }

    function elementDrag(e) {
        e = e || window.event;
        e.preventDefault();
        // calculate the new cursor position:
        pos1 = pos3 - e.clientX;
        pos2 = pos4 - e.clientY;
        pos3 = e.clientX;
        pos4 = e.clientY;
        // set the element's new position:
        element.style.top = (element.offsetTop - pos2) + "px";
        element.style.left = (element.offsetLeft - pos1) + "px";
    }

    function closeDragElement() {
        // stop moving when mouse button is released:
        document.onmouseup = null;
        document.onmousemove = null;
    }
}

let ws = null;

async function loadChartData(isBackground = false) {
    if (isLoading) return;

    isLoading = true;
    if (!isBackground) showLoading();

    try {
        const interval = timeframeMap[currentTimeframe];
        const limit = 1500; // Max per request

        // Binance Futures API endpoint (for perpetual contracts)
        const baseUrl = 'https://fapi.binance.com/fapi/v1/klines';

        // Fetch first batch
        const url1 = `${baseUrl}?symbol=${currentSymbol}&interval=${interval}&limit=${limit}`;
        const response1 = await fetch(url1);
        if (!response1.ok) throw new Error(`Failed to fetch data: ${response1.statusText}`);
        const data1 = await response1.json();

        // Fetch second batch for more history (500 more candles)
        const oldestTime = data1[0][0];
        const url2 = `${baseUrl}?symbol=${currentSymbol}&interval=${interval}&limit=500&endTime=${oldestTime - 1}`;
        const response2 = await fetch(url2);
        let data2 = [];
        if (response2.ok) {
            data2 = await response2.json();
        }

        // Combine: older data first, then newer
        const allData = [...data2, ...data1];

        // Transform Binance data to our format
        // Binance kline format: [openTime, open, high, low, close, volume, closeTime, ...]
        const candlesticks = allData.map(candle => ({
            time: candle[0], // Open time
            open: parseFloat(candle[1]),
            high: parseFloat(candle[2]),
            low: parseFloat(candle[3]),
            close: parseFloat(candle[4]),
            volume: parseFloat(candle[5])
        }));

        chart.setData(candlesticks);

        // Initial Calculation
        recalculateIndicatorsAndCycles(candlesticks);

        hideLoading();

        // Start WebSocket for live updates (only if not background, or check if WS exists)
        if (!isBackground) {
            startWebSocket(currentSymbol, interval);
        }

    } catch (error) {
        console.error('Error loading chart data:', error);
        if (!isBackground) {
            hideLoading();
            showError(`Failed to load chart data: ${error.message}`);
        }
    } finally {
        isLoading = false;
    }
}

function recalculateIndicatorsAndCycles(candlesticks) {
    // Calculate Momentum
    const closes = candlesticks.map(c => c.close);
    const highs = candlesticks.map(c => c.high);
    const lows = candlesticks.map(c => c.low);

    // Update Momentum Parameters
    cycleMomentum.cycs = parseInt(document.getElementById('mom-cycs').value) || 50;
    cycleMomentum.lbL = parseInt(document.getElementById('mom-lbl').value) || 5;
    cycleMomentum.lbR = parseInt(document.getElementById('mom-lbr').value) || 5;
    cycleMomentum.rangeLower = parseInt(document.getElementById('mom-min').value) || 5;
    cycleMomentum.rangeUpper = parseInt(document.getElementById('mom-max').value) || 60;

    const momentumValues = cycleMomentum.calculate(closes);
    chart.setMomentum(momentumValues);

    // Detect Divergences
    const divergences = cycleMomentum.detectDivergences(momentumValues, highs, lows);
    chart.setDivergences(divergences);

    // Detect Cycles
    const useMomentum = document.getElementById('use-momentum-rule').checked;

    const showIndexCycles = document.getElementById('show-index-cycles').checked;
    const showInverseCycles = document.getElementById('show-inverse-cycles').checked;

    // Always use custom min/max values from visible inputs
    const minDuration = parseInt(document.getElementById('custom-min').value) || 24;
    const maxDuration = parseInt(document.getElementById('custom-max').value) || 44;

    const priorityMinDuration = document.getElementById('priority-24-bars').checked;

    let cycles = [];

    // Always detect inverted cycles for Target Line calculation (background)
    // If showInverseCycles is true, we might use a version with manualCycle applied, but for target line stats we usually want the auto-detected ones or consistent ones?
    // Let's calculate the pure auto one for target line if needed, or consistent with display.
    // The target line logic uses `invertedCyclesForTarget`. 
    // We calculate it here.
    const invertedCyclesForTarget = cycleDetector.detectCycles(candlesticks, useMomentum, momentumValues, true /* invert */, minDuration, maxDuration, priorityMinDuration);

    // 1. Index Cycles (User Def: Low-High-Low => Code: Inverted)
    if (showIndexCycles) {
        // Optimization: reuse the one calculated for target line if possible, or detect fresh
        // Index is now Inverted logic (Low-High-Low)
        const cyclesToIndex = cycleDetector.detectCycles(candlesticks, useMomentum, momentumValues, true /* invert */, minDuration, maxDuration, priorityMinDuration, currentManualCycle);
        cycles = cycles.concat(cyclesToIndex);
    }

    // 2. Inverse Cycles (User Def: High-Low-High => Code: Normal)
    if (showInverseCycles) {
        // Inverse is now Normal logic (High-Low-High)
        // Note: manual cycle usually applied to Index logic, but if user sets manual, we apply it to whatever is active. 
        // We passed currentManualCycle to Index above. Should we pass to Inverse too?
        // Let's pass it to both if active, or rely on internal logic. 
        // For distinct visualization, usually manual is one or the other.
        // Assuming user uses manual primarily for the main cycle (Index).
        // But if they are viewing Inverse... let's stick to Index having priority or both.
        // I will pass it to Inverse too just in case they are focusing on that.
        const cyclesToInverse = cycleDetector.detectCycles(candlesticks, useMomentum, momentumValues, false /* invert */, minDuration, maxDuration, priorityMinDuration, currentManualCycle);
        cycles = cycles.concat(cyclesToInverse);
    }

    // Sort to keep drawing order consistent (by start index)
    cycles.sort((a, b) => a.startIndex - b.startIndex);

    chart.setCycles(cycles);

    // Set Range End Line for the last active cycle
    // The line shows where the max duration ends for the most recent cycle
    if (cycles.length > 0) {
        const lastCycle = cycles[cycles.length - 1];
        const currentBarIndex = candlesticks.length - 1;
        const cycleEndAtMax = lastCycle.startIndex + maxDuration;

        // Show line if cycle is still within range (not yet at max)
        // Line disappears when current bar reaches max duration
        if (currentBarIndex < cycleEndAtMax) {
            const isIndex = lastCycle.type === 'inverted'; // Inverted (Low-High-Low)
            const rangeColor = isIndex ? '#3b82f6' : '#ef4444'; // Blue for Index, Red for Normal (Inverse)

            // Assuming chart.setRangeEndLine supports 3rd argument for color
            chart.setRangeEndLine(lastCycle.startIndex, maxDuration, rangeColor);
        } else {
            chart.setRangeEndLine(null, null);
        }
    } else {
        chart.setRangeEndLine(null, null);
    }

    updateStatistics(cycles, invertedCyclesForTarget);

    // Update Closure Markers ('S' Persistent)
    // Use firstPotentialEnd from cycles
    const closureTimestamps = cycles.map(c => {
        // use firstPotentialEnd if available, else fallback to endIndex
        const potentialEnd = (c.firstPotentialEnd !== undefined && c.firstPotentialEnd !== null) ? c.firstPotentialEnd : c.endIndex;
        return candlesticks[potentialEnd]?.time;
    }).filter(t => t);

    chart.clearClosureMarkers();
    chart.addClosureMarkers(closureTimestamps);

    // Process Bot Trading
    // Index cycles (inverted in code) -> LONG at closure
    // Inverse cycles (normal in code) -> SHORT at closure
    const indexCyclesForBot = cycleDetector.detectCycles(candlesticks, useMomentum, momentumValues, true, minDuration, maxDuration, priorityMinDuration);
    const inverseCyclesForBot = cycleDetector.detectCycles(candlesticks, useMomentum, momentumValues, false, minDuration, maxDuration, priorityMinDuration);

    cycleBot.processAllCandles(candlesticks, indexCyclesForBot, inverseCyclesForBot, momentumValues);
    updateBotWidget();
}

function startWebSocket(symbol, interval) {
    if (ws) {
        ws.close();
    }

    const wsUrl = `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${interval}`;
    ws = new WebSocket(wsUrl);

    ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.e === 'kline') {
            const k = message.k;
            const candle = {
                time: k.t,
                open: parseFloat(k.o),
                high: parseFloat(k.h),
                low: parseFloat(k.l),
                close: parseFloat(k.c),
                volume: parseFloat(k.v)
            };

            updateChartData(candle, k.x);
        }
    };

    ws.onerror = (error) => {
        console.error('WebSocket error:', error);
    };
}

function updateChartData(newCandle, isClosed) {
    const currentData = chart.data;
    if (currentData.length === 0) return;

    const lastCandle = currentData[currentData.length - 1];

    if (newCandle.time === lastCandle.time) {
        // Update existing candle
        currentData[currentData.length - 1] = newCandle;
    } else {
        // New candle started
        currentData.push(newCandle);
        // Keep limit to avoid memory issues (optional, but good practice)
        if (currentData.length > 1000) {
            currentData.shift();
        }
    }

    // Update Chart Data (this triggers a redraw of candles)
    chart.setData(currentData);

    // Recalculate everything
    recalculateIndicatorsAndCycles(currentData);
}

function updateStatistics(cycles, invertedCyclesForTarget = null) {
    // Separate cycles by type
    const indexCycles = cycles.filter(c => c.type === 'inverted'); // Inverted in code = Index (L-H-L)
    const inverseCycles = cycles.filter(c => c.type !== 'inverted'); // Normal in code = Inverse (H-L-H)
    const candles = chart.data;

    // Helper to calculate comprehensive stats for a cycle set
    const calcCycleStats = (cycleSet, prefix) => {
        const countEl = document.getElementById(`${prefix}-count`);
        const avgDurEl = document.getElementById(`${prefix}-avg-dur`);
        const maxPriceEl = document.getElementById(`${prefix}-max-price`);
        const stdEl = document.getElementById(`${prefix}-std`);
        const volPreEl = document.getElementById(`${prefix}-vol-pre`);
        const volPostEl = document.getElementById(`${prefix}-vol-post`);
        const trendCanvas = document.getElementById(`${prefix}-trend-chart`);
        const distCanvas = document.getElementById(`${prefix}-dist-chart`);
        const volCanvas = document.getElementById(`${prefix}-vol-chart`);

        if (!cycleSet || cycleSet.length === 0) {
            countEl.textContent = '0';
            avgDurEl.textContent = '-';
            maxPriceEl.textContent = '-';
            stdEl.textContent = '-';
            volPreEl.textContent = '-';
            volPostEl.textContent = '-';
            clearCanvas(trendCanvas);
            clearCanvas(distCanvas);
            clearCanvas(volCanvas);
            return null;
        }

        // Basic stats
        const durations = cycleSet.map(c => c.duration);
        const avgDuration = durations.reduce((a, b) => a + b, 0) / cycleSet.length;
        const variance = durations.reduce((a, b) => a + Math.pow(b - avgDuration, 2), 0) / cycleSet.length;
        const stdDev = Math.sqrt(variance);

        // Max price variation within cycle
        const priceVariations = cycleSet.map(c => {
            if (c.type === 'inverted') {
                // Index (L-H-L): max variation from low to high
                return ((c.maxPrice - c.startPrice) / c.startPrice) * 100;
            } else {
                // Inverse (H-L-H): max variation from high to low
                return ((c.startPrice - c.minPrice) / c.startPrice) * 100;
            }
        });
        const maxPriceVar = Math.max(...priceVariations);

        // Volume Delta (3 bars vs 10 bars before/after cycle close)
        // Collect per-cycle data for the chart
        const volPreData = [];
        const volPostData = [];
        let totalVolPre = 0, totalVolPost = 0, volCount = 0;

        cycleSet.forEach(cycle => {
            const closeIndex = cycle.endIndex;
            if (closeIndex < 13 || closeIndex > candles.length - 4) return;

            // 3 bars before close vs 10 bars before those
            let vol3Pre = 0, vol10Pre = 0;
            for (let i = 1; i <= 3; i++) vol3Pre += candles[closeIndex - i]?.volume || 0;
            vol3Pre /= 3;
            for (let i = 4; i <= 13; i++) vol10Pre += candles[closeIndex - i]?.volume || 0;
            vol10Pre /= 10;

            let deltaPre = 0, deltaPost = 0;
            if (vol10Pre > 0) {
                deltaPre = ((vol3Pre - vol10Pre) / vol10Pre) * 100;
                totalVolPre += deltaPre;
            }

            // 3 bars after close vs baseline
            let vol3Post = 0;
            for (let i = 1; i <= 3; i++) vol3Post += candles[closeIndex + i]?.volume || 0;
            vol3Post /= 3;
            if (vol10Pre > 0) {
                deltaPost = ((vol3Post - vol10Pre) / vol10Pre) * 100;
                totalVolPost += deltaPost;
            }

            volPreData.push(deltaPre);
            volPostData.push(deltaPost);
            volCount++;
        });

        const avgVolPre = volCount > 0 ? totalVolPre / volCount : 0;
        const avgVolPost = volCount > 0 ? totalVolPost / volCount : 0;

        // Calculate First→End (bars from first valid close position to actual close)
        // minDuration is available from the outer scope
        const firstEndDeltas = cycleSet.map(c => {
            const firstEnd = c.firstPotentialEnd || c.endIndex;
            return c.endIndex - firstEnd;
        }).filter(d => d >= 0);
        const avgFirstEnd = firstEndDeltas.length > 0
            ? firstEndDeltas.reduce((a, b) => a + b, 0) / firstEndDeltas.length
            : 0;

        // Update DOM
        const firstEndEl = document.getElementById(`${prefix}-first-end`);
        countEl.textContent = cycleSet.length;
        avgDurEl.textContent = avgDuration.toFixed(1) + ' bars';
        maxPriceEl.textContent = maxPriceVar.toFixed(2) + '%';
        stdEl.textContent = stdDev.toFixed(1);
        firstEndEl.textContent = avgFirstEnd.toFixed(1) + ' bars';
        volPreEl.textContent = (avgVolPre >= 0 ? '+' : '') + avgVolPre.toFixed(1) + '%';
        volPreEl.style.color = avgVolPre >= 0 ? '#10b981' : '#ef4444';
        volPostEl.textContent = (avgVolPost >= 0 ? '+' : '') + avgVolPost.toFixed(1) + '%';
        volPostEl.style.color = avgVolPost >= 0 ? '#10b981' : '#ef4444';

        // Draw charts
        drawTrendChart(trendCanvas, durations);
        drawDistributionChart(distCanvas, durations);
        drawVolumeChart(volCanvas, volPreData, volPostData);

        return { avgDuration, stdDev };
    };

    // Calculate stats for both cycle types
    calcCycleStats(indexCycles, 'idx');
    calcCycleStats(inverseCycles, 'inv');

    // Calculate avgDrop for target line calculation
    let avgDrop = 0;
    if (cycles.length > 0) {
        const drops = cycles.map(c => {
            if (c.type === 'inverted') {
                return ((c.maxPrice - c.endPrice) / c.maxPrice) * 100;
            } else {
                return ((c.startPrice - c.minPrice) / c.startPrice) * 100;
            }
        });
        avgDrop = drops.reduce((a, b) => a + b, 0) / cycles.length;
    }

    // Target line logic
    if (invertedCyclesForTarget && invertedCyclesForTarget.length > 0) {
        const lastInvertedCycle = invertedCyclesForTarget[invertedCyclesForTarget.length - 1];
        const candlesticks = chart.data;
        const isCycleClosed = lastInvertedCycle.endIndex < candlesticks.length - 1;

        if (isCycleClosed) {
            const targetPrice = lastInvertedCycle.endPrice - (lastInvertedCycle.endPrice * avgDrop / 100);
            chart.setTargetLine(targetPrice, avgDrop);
        } else {
            chart.setTargetLine(null);
        }
    } else {
        chart.setTargetLine(null);
    }
}

function clearCanvas(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function drawTrendChart(canvas, durations) {
    if (!canvas || durations.length < 5) {
        clearCanvas(canvas);
        return;
    }

    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    // Calculate rolling 5 average
    const rollingData = [];
    for (let i = 4; i < durations.length; i++) {
        const window = durations.slice(i - 4, i + 1);
        const avg = window.reduce((a, b) => a + b, 0) / 5;
        rollingData.push(avg);
    }

    if (rollingData.length < 2) {
        clearCanvas(canvas);
        return;
    }

    const min = Math.min(...rollingData) * 0.9;
    const max = Math.max(...rollingData) * 1.1;
    const range = max - min || 1;

    // Padding: left for scale, others for margin
    const leftPadding = 35;
    const padding = 8;
    const plotWidth = width - leftPadding - padding;
    const plotHeight = height - padding * 2;
    const xStep = plotWidth / (rollingData.length - 1);

    // Draw vertical scale
    ctx.fillStyle = '#9ca3af';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const scaleSteps = 4;
    for (let i = 0; i <= scaleSteps; i++) {
        const val = min + (range * i / scaleSteps);
        const y = padding + plotHeight - (i / scaleSteps) * plotHeight;
        ctx.fillText(Math.round(val).toString(), leftPadding - 5, y);

        // Draw horizontal grid line
        ctx.strokeStyle = 'rgba(255,255,255,0.1)';
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(leftPadding, y);
        ctx.lineTo(width - padding, y);
        ctx.stroke();
    }

    // Draw rolling average line
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 2;
    ctx.beginPath();

    rollingData.forEach((d, i) => {
        const x = leftPadding + i * xStep;
        const y = padding + plotHeight - ((d - min) / range) * plotHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });

    ctx.stroke();

    // Add "Rolling 5" label
    ctx.fillStyle = '#6366f1';
    ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Rolling 5', leftPadding + 2, padding + 8);
}

function drawVolumeChart(canvas, preData, postData) {
    if (!canvas || preData.length < 2) {
        clearCanvas(canvas);
        return;
    }

    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    // Combine data to find range
    const allData = [...preData, ...postData];
    const min = Math.min(...allData, 0) * 1.1;
    const max = Math.max(...allData, 0) * 1.1;
    const range = (max - min) || 1;

    const leftPadding = 30;
    const padding = 8;
    const plotWidth = width - leftPadding - padding;
    const plotHeight = height - padding * 2;
    const xStep = plotWidth / (preData.length - 1 || 1);

    // Draw zero line
    const zeroY = padding + plotHeight - ((0 - min) / range) * plotHeight;
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(leftPadding, zeroY);
    ctx.lineTo(width - padding, zeroY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw scale
    ctx.fillStyle = '#9ca3af';
    ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(Math.round(max) + '%', leftPadding - 3, padding);
    ctx.fillText('0%', leftPadding - 3, zeroY);
    ctx.fillText(Math.round(min) + '%', leftPadding - 3, height - padding);

    // Draw Pre line (green)
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    preData.forEach((d, i) => {
        const x = leftPadding + i * xStep;
        const y = padding + plotHeight - ((d - min) / range) * plotHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Draw Post line (red/orange)
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    postData.forEach((d, i) => {
        const x = leftPadding + i * xStep;
        const y = padding + plotHeight - ((d - min) / range) * plotHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Legend
    ctx.font = '8px Inter, sans-serif';
    ctx.fillStyle = '#10b981';
    ctx.textAlign = 'left';
    ctx.fillText('Pre', leftPadding + 2, padding + 6);
    ctx.fillStyle = '#f59e0b';
    ctx.fillText('Post', leftPadding + 25, padding + 6);
}

function drawDistributionChart(canvas, durations) {
    if (!canvas || durations.length < 3) {
        clearCanvas(canvas);
        return;
    }

    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    // Create histogram bins
    const min = Math.min(...durations);
    const max = Math.max(...durations);
    const range = max - min || 1;
    const binCount = Math.min(10, durations.length);
    const binWidth = range / binCount;

    const bins = new Array(binCount).fill(0);
    durations.forEach(d => {
        const binIndex = Math.min(binCount - 1, Math.floor((d - min) / binWidth));
        bins[binIndex]++;
    });

    const maxBin = Math.max(...bins);
    const padding = 5;
    const plotWidth = width - padding * 2;
    const plotHeight = height - padding * 2;
    const barWidth = plotWidth / binCount;

    // Draw bars
    ctx.fillStyle = 'rgba(139, 92, 246, 0.6)';
    bins.forEach((count, i) => {
        const barHeight = (count / maxBin) * plotHeight;
        const x = padding + i * barWidth;
        const y = padding + plotHeight - barHeight;
        ctx.fillRect(x, y, barWidth - 1, barHeight);
    });

    // Draw gaussian curve overlay
    const mean = durations.reduce((a, b) => a + b, 0) / durations.length;
    const variance = durations.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / durations.length;
    const stdDev = Math.sqrt(variance);

    if (stdDev > 0) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1;
        ctx.beginPath();

        for (let x = 0; x < plotWidth; x++) {
            const val = min + (x / plotWidth) * range;
            const gaussian = Math.exp(-Math.pow(val - mean, 2) / (2 * stdDev * stdDev));
            const y = padding + plotHeight - gaussian * plotHeight;
            if (x === 0) ctx.moveTo(padding + x, y);
            else ctx.lineTo(padding + x, y);
        }

        ctx.stroke();
    }
}

function calculateRollingMedian(cycles, windowSize) {
    if (cycles.length < windowSize) return [];

    const medians = [];
    const durations = cycles.map(c => c.duration);

    for (let i = windowSize - 1; i < durations.length; i++) {
        const window = durations.slice(i - windowSize + 1, i + 1);
        // Sort to find median
        window.sort((a, b) => a - b);
        const mid = Math.floor(window.length / 2);
        const median = window.length % 2 !== 0 ? window[mid] : (window[mid - 1] + window[mid]) / 2;
        medians.push(median);
    }
    return medians;
}

function drawStatsChart(data) {
    const canvas = document.getElementById('stats-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;

    ctx.clearRect(0, 0, width, height);

    if (data.length === 0) {
        ctx.fillStyle = '#9ca3af';
        ctx.font = '12px Inter';
        ctx.textAlign = 'center';
        ctx.fillText('Not enough data (need 10+ cycles)', width / 2, height / 2);
        return;
    }

    // Scale
    const minVal = Math.min(...data) * 0.9;
    const maxVal = Math.max(...data) * 1.1;
    const range = maxVal - minVal || 1;

    const padding = 10;
    const plotWidth = width - padding * 2;
    const plotHeight = height - padding * 2;

    const xStep = plotWidth / (data.length - 1 || 1);

    // Draw Line
    ctx.beginPath();
    ctx.strokeStyle = '#6366f1'; // Accent color
    ctx.lineWidth = 2;

    data.forEach((val, i) => {
        const x = padding + i * xStep;
        const y = height - padding - ((val - minVal) / range) * plotHeight;

        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });

    ctx.stroke();

    // Draw Points
    ctx.fillStyle = '#8b5cf6';
    data.forEach((val, i) => {
        const x = padding + i * xStep;
        const y = height - padding - ((val - minVal) / range) * plotHeight;

        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
    });
}

function showLoading() {
    const loading = document.getElementById('loading');
    loading.classList.remove('hidden');
}

function hideLoading() {
    const loading = document.getElementById('loading');
    loading.classList.add('hidden');
}

function showError(message) {
    // Create error notification
    const errorDiv = document.createElement('div');
    errorDiv.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: linear-gradient(135deg, #ef4444, #dc2626);
        color: white;
        padding: 1rem 1.5rem;
        border-radius: 12px;
        box-shadow: 0 4px 12px rgba(239, 68, 68, 0.3);
        z-index: 1000;
        animation: slideInRight 0.3s ease-out;
        font-family: Inter, sans-serif;
        max-width: 400px;
    `;
    errorDiv.textContent = message;

    document.body.appendChild(errorDiv);

    // Auto-remove after 5 seconds
    setTimeout(() => {
        errorDiv.style.animation = 'slideOutRight 0.3s ease-out';
        setTimeout(() => errorDiv.remove(), 300);
    }, 5000);
}

// Add animation keyframes
const style = document.createElement('style');
style.textContent = `
    @keyframes slideInRight {
        from {
            transform: translateX(100%);
            opacity: 0;
        }
        to {
            transform: translateX(0);
            opacity: 1;
        }
    }
    
    @keyframes slideOutRight {
        from {
            transform: translateX(0);
            opacity: 1;
        }
        to {
            transform: translateX(100%);
            opacity: 0;
        }
    }
`;
document.head.appendChild(style);

// ===== BOT WIDGET FUNCTIONS =====

function setupBotWidget() {
    // Bot is now a fixed section, no longer draggable

    // Listen for settings changes
    const balanceInput = document.getElementById('bot-balance');
    const leverageInput = document.getElementById('bot-leverage');
    const capitalInput = document.getElementById('bot-capital');
    const feesToggle = document.getElementById('bot-fees');
    const tp1PctInput = document.getElementById('bot-tp1-pct');
    const tp1CloseInput = document.getElementById('bot-tp1-close');
    const tp2PctInput = document.getElementById('bot-tp2-pct');

    const updateBotConfig = () => {
        cycleBot.updateConfig({
            startingBalance: balanceInput.value,
            leverage: leverageInput.value,
            capitalPercentage: capitalInput.value,
            feesEnabled: feesToggle.checked,
            tp1AvgPercent: tp1PctInput ? tp1PctInput.value : 50,
            tp1CloseFraction: tp1CloseInput ? tp1CloseInput.value : 60,
            tp2AccountPercent: tp2PctInput ? tp2PctInput.value : 1
        });
        // Recalculate with new settings
        if (chart.data && chart.data.length > 0) {
            recalculateIndicatorsAndCycles(chart.data);
        }
    };

    balanceInput.addEventListener('change', updateBotConfig);
    leverageInput.addEventListener('change', updateBotConfig);
    capitalInput.addEventListener('change', updateBotConfig);
    feesToggle.addEventListener('change', updateBotConfig);
    if (tp1PctInput) tp1PctInput.addEventListener('change', updateBotConfig);
    if (tp1CloseInput) tp1CloseInput.addEventListener('change', updateBotConfig);
    if (tp2PctInput) tp2PctInput.addEventListener('change', updateBotConfig);

    // Bot toggle
    const botToggle = document.getElementById('bot-enabled');
    const botStatus = document.getElementById('bot-status');

    botToggle.addEventListener('change', () => {
        const isEnabled = botToggle.checked;
        botStatus.textContent = isEnabled ? 'ON' : 'OFF';
        botStatus.classList.toggle('active', isEnabled);

        if (isEnabled) {
            // Recalculate to get trades
            if (chart.data && chart.data.length > 0) {
                recalculateIndicatorsAndCycles(chart.data);
            }
        } else {
            // Clear trade markers when disabled
            chart.clearTradeMarkers();
            // Reset widget stats
            document.getElementById('bot-pnl').textContent = '$0.00';
            document.getElementById('bot-winrate').textContent = '0%';
            document.getElementById('bot-trades').textContent = '0';
            document.getElementById('bot-current-balance').textContent = '$' + cycleBot.startingBalance.toFixed(2);
        }
    });

    // Initial status
    botStatus.textContent = botToggle.checked ? 'ON' : 'OFF';
    botStatus.classList.toggle('active', botToggle.checked);
}

function isBotEnabled() {
    const toggle = document.getElementById('bot-enabled');
    return toggle && toggle.checked;
}

function updateBotWidget() {
    if (!isBotEnabled()) {
        chart.clearTradeMarkers();
        return;
    }

    const stats = cycleBot.getStats();

    // Update PnL
    const pnlEl = document.getElementById('bot-pnl');
    const pnlValue = stats.totalPnL;
    pnlEl.textContent = (pnlValue >= 0 ? '+' : '') + '$' + pnlValue.toFixed(2);
    pnlEl.className = 'stat-value ' + (pnlValue >= 0 ? 'positive' : 'negative');

    // Update PnL %
    const pnlPercentEl = document.getElementById('bot-pnl-percent');
    const pnlPercentValue = stats.pnlPercent;
    pnlPercentEl.textContent = (pnlPercentValue >= 0 ? '+' : '') + pnlPercentValue.toFixed(2) + '%';
    pnlPercentEl.className = 'stat-value ' + (pnlPercentValue >= 0 ? 'positive' : 'negative');

    // Update Win Rate
    const winrateEl = document.getElementById('bot-winrate');
    winrateEl.textContent = stats.winRate.toFixed(1) + '%';

    // Update Trades count
    document.getElementById('bot-trades').textContent = stats.totalTrades;

    // Update Current Balance
    const balanceEl = document.getElementById('bot-current-balance');
    balanceEl.textContent = '$' + stats.currentBalance.toFixed(2);
    balanceEl.className = 'stat-value ' + (stats.currentBalance >= cycleBot.startingBalance ? 'positive' : 'negative');

    // Set trade markers on chart
    const trades = cycleBot.getTrades();
    console.log('Bot trades:', trades.length, 'trades', trades.slice(0, 3));
    chart.setTradeMarkers(trades);
    chart.setExitMarkers(trades);
    chart.setTradeLines(trades);

    // Draw Equity Chart
    drawEquityChart();
}

function drawEquityChart() {
    const canvas = document.getElementById('bot-equity-chart');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;

    ctx.clearRect(0, 0, width, height);

    const equityCurve = cycleBot.getEquityCurve();
    if (equityCurve.length < 2) {
        // Draw starting balance line
        ctx.strokeStyle = '#6366f1';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(0, height / 2);
        ctx.lineTo(width, height / 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#9ca3af';
        ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('No trades yet', width / 2, height / 2 + 4);
        return;
    }

    // Get balance data including starting
    const balances = [cycleBot.startingBalance, ...equityCurve.map(e => e.balance)];
    const minBal = Math.min(...balances) * 0.98;
    const maxBal = Math.max(...balances) * 1.02;
    const range = maxBal - minBal || 1;

    const padding = 5;
    const plotWidth = width - padding * 2;
    const plotHeight = height - padding * 2;
    const xStep = plotWidth / (balances.length - 1);

    // Draw starting balance reference line
    const startY = padding + plotHeight - ((cycleBot.startingBalance - minBal) / range) * plotHeight;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padding, startY);
    ctx.lineTo(width - padding, startY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw equity curve
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, 'rgba(16, 185, 129, 0.3)');
    gradient.addColorStop(1, 'rgba(16, 185, 129, 0)');

    // Fill area under curve
    ctx.beginPath();
    balances.forEach((bal, i) => {
        const x = padding + i * xStep;
        const y = padding + plotHeight - ((bal - minBal) / range) * plotHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.lineTo(padding + (balances.length - 1) * xStep, height - padding);
    ctx.lineTo(padding, height - padding);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    // Draw line
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.beginPath();
    balances.forEach((bal, i) => {
        const x = padding + i * xStep;
        const y = padding + plotHeight - ((bal - minBal) / range) * plotHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Draw current balance dot
    const lastBal = balances[balances.length - 1];
    const lastX = padding + (balances.length - 1) * xStep;
    const lastY = padding + plotHeight - ((lastBal - minBal) / range) * plotHeight;

    ctx.fillStyle = lastBal >= cycleBot.startingBalance ? '#10b981' : '#ef4444';
    ctx.beginPath();
    ctx.arc(lastX, lastY, 4, 0, Math.PI * 2);
    ctx.fill();
}
