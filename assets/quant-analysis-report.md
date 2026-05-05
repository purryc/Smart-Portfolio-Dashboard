# Quant Architecture Analysis: Qlib, Backtrader, vn.py, Lean

This report reads the requested source files from:

- `/tmp/quant-projects/qlib`
- `/tmp/quant-projects/backtrader`
- `/tmp/quant-projects/vnpy`
- `/tmp/quant-projects/Lean`

The goal is to extract reusable architecture patterns for a portfolio-level macro quant engine redesign.

## Executive Takeaways

1. Separate research factors, inference data, learning data, portfolio target generation, risk overrides, and execution. Qlib and Lean are the clearest references here.
2. Treat alpha output as a typed, time-bounded object, not just a raw score. Lean's `Insight` includes symbol, direction, horizon, magnitude, confidence, weight, source model, and expiry.
3. Use two data processing paths: one inference-safe path and one learning path that may use labels or sample filters. Qlib's `DataHandlerLP` and vn.py alpha dataset both do this.
4. Normalize cross-sectionally at a rebalance timestamp. Qlib's `CSRankNorm` and `CSZScoreNorm` are directly applicable to macro and cross-asset ranking.
5. Use target-position execution rather than signal-driven order scattering. vn.py's alpha template converts desired targets into order diffs, while Lean converts insights into `PortfolioTarget`s.
6. Design the engine as event/slice based. Backtrader, vn.py, and Lean all have a clear "new data arrives, update state, notify strategy/models, emit output" loop.

---

## Project 1: Qlib

### Files Read

- `qlib/data/dataset/processor.py`
- `qlib/contrib/data/handler.py`
- `qlib/model/base.py`
- `qlib/contrib/model/pytorch_lstm.py`
- `qlib/contrib/data/loader.py` for `Alpha158DL`
- `qlib/data/dataset/handler.py` for `DataHandlerLP`

### Core Architecture

Qlib is built around an offline research-to-inference pipeline:

1. A data loader defines feature expressions and labels.
2. A `DataHandler` loads raw data into a multi-index dataframe.
3. A `DataHandlerLP` creates three data views:
   - raw data: `DK_R`
   - inference data: `DK_I`
   - learning data: `DK_L`
4. Processor chains fit and transform data.
5. A `Dataset` segments the processed data into train, validation, and test windows.
6. A `Model` trains on the learning data and predicts on inference data.
7. Predictions are consumed by downstream workflow/portfolio modules as ranked scores.

The key design choice is that Qlib does not treat a factor as a Python function interface with a single method. A factor is usually an expression string plus a feature name, evaluated by `QlibDataLoader`. Examples include:

```python
fields += ["Mean($close, %d)/$close" % d for d in windows]
names += ["MA%d" % d for d in windows]
```

The factor interface is therefore:

- expression: `"Mean($close, 20)/$close"`
- name: `"MA20"`
- group: usually `"feature"` in the dataframe column hierarchy
- temporal context: instrument/date multi-index
- downstream processors: normalization, NaN handling, label filtering

### Factor Model

`Alpha158DL.get_feature_config()` builds the classic Qlib Alpha158 feature set from groups:

- Candlestick shape factors: `KMID`, `KLEN`, `KUP`, `KLOW`, `KSFT`
- Price-relative factors: `OPEN0`, `HIGH0`, `LOW0`, `VWAP0`
- Rolling trend/level factors: `ROC`, `MA`, `STD`, `BETA`, `RSQR`, `RESI`
- Range/location factors: `MAX`, `MIN`, `QTLU`, `QTLD`, `RANK`, `RSV`, `IMAX`, `IMIN`, `IMXD`
- Price-volume factors: `CORR`, `CORD`
- Directional count/RSI-like factors: `CNTP`, `CNTN`, `CNTD`, `SUMP`, `SUMN`, `SUMD`
- Volume factors: `VMA`, `VSTD`, `WVMA`, `VSUMP`, `VSUMN`, `VSUMD`

The default label in `Alpha158` is:

```python
return ["Ref($close, -2)/Ref($close, -1) - 1"], ["LABEL0"]
```

This is a future return label, shifted to avoid same-day leakage in the standard daily workflow.

### Cross-Sectional Ranking and Normalization

Qlib has two cross-sectional processors that matter for a portfolio engine:

```python
class CSZScoreNorm(Processor):
    def __init__(self, fields_group=None, method="zscore")
    def __call__(self, df)
```

`CSZScoreNorm` groups by `"datetime"` and applies either normal z-score or robust z-score within each date.

```python
class CSRankNorm(Processor):
    def __init__(self, fields_group=None)
    def __call__(self, df)
```

`CSRankNorm`:

```python
t = df[cols].groupby("datetime", group_keys=False).rank(pct=True)
t -= 0.5
t *= 3.46
df[cols] = t
```

This converts each day's cross-section to percentile ranks, centers it around zero, and scales by about `1 / std(uniform_rank)` so the ranked data has roughly unit standard deviation. This is a strong pattern for a macro engine that ranks countries, assets, sectors, or futures contracts at each rebalance time.

### Data Pipeline

`DataHandlerLP` is the main pattern to reuse:

```python
class DataHandlerLP(DataHandler):
    DK_R = "raw"
    DK_I = "infer"
    DK_L = "learn"
    PTYPE_I = "independent"
    PTYPE_A = "append"

    def process_data(self, with_fit: bool = False)
```

For `PTYPE_A`, Qlib runs:

```text
raw -> shared_processors -> infer_processors -> infer_df -> learn_processors -> learn_df
```

For `PTYPE_I`, it runs:

```text
raw -> shared_processors -> infer_processors -> infer_df
raw -> shared_processors -> learn_processors -> learn_df
```

This is the right pattern for macro factor production:

- Inference path: only transformations available in live use.
- Learning path: can drop missing labels, filter bad samples, use label-aware sampling, or standardize labels.
- Shared path: corporate action adjustment, frequency alignment, calendar joins, raw feature calculation.

Default processors in `Alpha360` show the division:

```python
_DEFAULT_LEARN_PROCESSORS = [
    {"class": "DropnaLabel"},
    {"class": "CSZScoreNorm", "kwargs": {"fields_group": "label"}},
]
_DEFAULT_INFER_PROCESSORS = [
    {"class": "ProcessInf", "kwargs": {}},
    {"class": "ZScoreNorm", "kwargs": {}},
    {"class": "Fillna", "kwargs": {}},
]
```

### Model Training and Prediction

Qlib's model interface is compact:

```python
class BaseModel(Serializable, metaclass=abc.ABCMeta):
    @abc.abstractmethod
    def predict(self, *args, **kwargs) -> object

class Model(BaseModel):
    def fit(self, dataset: Dataset, reweighter: Reweighter)
    @abc.abstractmethod
    def predict(self, dataset: Dataset, segment: Union[Text, slice] = "test") -> object
```

The PyTorch LSTM implementation demonstrates the train/predict workflow:

```python
class LSTM(Model):
    def fit(self, dataset: DatasetH, evals_result=dict(), save_path=None)
    def predict(self, dataset: DatasetH, segment: Union[Text, slice] = "test")

class LSTMModel(nn.Module):
    def forward(self, x)
```

In `fit()`, it prepares:

```python
df_train, df_valid, df_test = dataset.prepare(
    ["train", "valid", "test"],
    col_set=["feature", "label"],
    data_key=DataHandlerLP.DK_L,
)
```

In `predict()`, it uses:

```python
x_test = dataset.prepare(segment, col_set="feature", data_key=DataHandlerLP.DK_I)
return pd.Series(np.concatenate(preds), index=index)
```

This cleanly prevents label-derived processing from leaking into inference.

### Key Design Patterns

1. Expression-based factor registry: factors are declarative strings, not hard-wired class methods.
2. Multi-view data handler: raw, infer, and learn data are first-class.
3. Processor chain with fitting windows: normalizers fit on train windows only.
4. Cross-sectional date grouping: ranking/z-scoring happens across instruments at each date.
5. Model API returns indexed prediction series: predictions preserve `(datetime, instrument)` identity.

### Lessons for a Macro Portfolio Engine

1. Define macro factors as named expressions over aligned panel data, not as one-off scripts.
2. Use cross-sectional rank and robust z-score processors as reusable factor transforms.
3. Preserve separate `raw`, `infer`, and `learn` datasets to prevent leakage.
4. Require every model prediction to return a timestamp/entity-indexed score series.
5. Fit processors only on explicitly configured fit windows.

---

## Project 2: Backtrader

### Files Read

- `backtrader/strategy.py`
- `backtrader/cerebro.py`, first 200 lines and relevant methods
- `backtrader/analyzers/returns.py`
- `backtrader/indicators/__init__.py`
- `backtrader/linebuffer.py`
- `backtrader/lineiterator.py` for lifecycle defaults

### Core Architecture

Backtrader is an event-driven backtesting engine centered on:

- `Cerebro`: orchestrator for data feeds, strategies, analyzers, observers, broker, sizers, optimization, and execution loop.
- `Strategy`: user-defined strategy lifecycle and order/trade notification surface.
- `LineBuffer`: time series storage abstraction.
- Indicators: line-based transformations of lines.
- Analyzers: lifecycle-attached performance/statistics modules.

`Cerebro` parameters reveal important execution decisions:

- `preload`: load data feeds before running.
- `runonce`: vectorized indicator calculation.
- `live`: event-based live mode.
- `exactbars`: memory-saving line buffers.
- `stdstats`: default observers.
- `optdatas` and `optreturn`: optimization speed controls.

### Time Series Model: Lines

Backtrader models all time series as "lines". `LineBuffer` is the core primitive:

```python
class LineBuffer(LineSingle):
    UnBounded, QBuffer = (0, 1)

    def __getitem__(self, ago)
    def __setitem__(self, ago, value)
    def forward(self, value=NAN, size=1)
    def backwards(self, size=1, force=False)
    def qbuffer(self, savemem=0, extrasize=0)
```

The core convention:

- `line[0]`: current value
- `line[-1]`: future/right-side extension when replaying/resampling
- `line[1]`: previous value
- `forward()`: advances the logical clock
- `qbuffer()`: keeps only the minimum required rolling buffer for memory savings

This "current value is always index zero" model makes indicators and strategies simpler because calculation code does not pass explicit timestamps around.

### Strategy Lifecycle

Key signatures:

```python
class Strategy(with_metaclass(MetaStrategy, StrategyBase)):
    def start(self)
    def stop(self)
    def notify_order(self, order)
    def notify_trade(self, trade)
    def notify_cashvalue(self, cash, value)
    def notify_fund(self, cash, value, fundvalue, shares)
    def notify_store(self, msg, *args, **kwargs)
    def notify_data(self, data, status, *args, **kwargs)
```

From `LineIterator`, strategies also inherit:

```python
def prenext(self)
def nextstart(self)
def next(self)
```

Lifecycle behavior:

- `start()` runs before the backtest starts.
- `prenext()` runs before all data/indicator minimum periods are ready.
- `nextstart()` runs once when the minimum period is first satisfied.
- `next()` runs for each subsequent bar.
- `notify_order()` and `notify_trade()` receive broker/execution updates.
- `stop()` runs before the strategy stops.

Backtrader's internal `_next()` calls analyzers and observers after the strategy's line iteration step.

### Multiple Data Feeds

`Cerebro.adddata()` assigns IDs, environment, data names, feed references, and live-mode flags:

```python
def adddata(self, data, name=None):
    data._id = next(self._dataid)
    data.setenvironment(self)
    self.datas.append(data)
    self.datasbyname[data._name] = data
```

It also supports:

```python
def replaydata(self, dataname, name=None, **kwargs)
def resampledata(self, dataname, name=None, **kwargs)
def chaindata(self, *args, **kwargs)
def rolloverdata(self, *args, **kwargs)
```

The strategy tracks minimum periods per data feed. `_periodset()` walks indicator ownership and clocks, so multi-data and multi-timeframe strategies do not call `next()` until the relevant minimum windows are ready.

### Analyzers

Analyzers attach to strategies through `Cerebro.addanalyzer()`:

```python
def addanalyzer(self, ancls, *args, **kwargs):
    self.analyzers.append((ancls, args, kwargs))
```

Strategy instantiation creates named analyzer instances:

```python
def _addanalyzer(self, ancls, *anargs, **ankwargs):
    analyzer = ancls(*anargs, **ankwargs)
    self.analyzers.append(analyzer, anname)
```

The `Returns` analyzer demonstrates the pattern:

```python
class Returns(TimeFrameAnalyzerBase):
    def start(self)
    def stop(self)
    def _on_dt_over(self)
```

It calculates:

- `rtot`: total compound log return
- `ravg`: average period return
- `rnorm`: annualized return
- `rnorm100`: annualized percent return

Available analyzers include return, time return, drawdown, period stats, SQN, Sharpe, Calmar, annual return, transactions, trade analyzer, PyFolio, leverage, rolling log returns, and position value.

### Indicator Framework

`indicators/__init__.py` imports a library of line-based indicators into the public indicator namespace:

- moving averages: SMA, EMA, SMMA, WMA, DEMA, KAMA, HMA
- volatility/deviation: ATR, Bollinger, deviation
- oscillators: RSI, MACD, stochastic, Williams, CCI, TSI
- trend/range: Aroon, directional movement, pivot point, Ichimoku
- statistical: OLS, Hurst, percent rank, percent change

### Key Design Patterns

1. Line abstraction: time series behavior is standardized across data, indicators, observers, and strategies.
2. Orchestrator object: `Cerebro` centralizes data feeds, strategies, analyzers, broker, and run settings.
3. Lifecycle hooks: strategy code lives in `start`, `prenext`, `nextstart`, `next`, `notify_*`, and `stop`.
4. Analyzer plug-ins: analysis is separated from trading logic.
5. Memory modes: same strategy can run full-history or rolling-buffer depending on memory/performance needs.

### Lessons for a Macro Portfolio Engine

1. Use a common time series abstraction with current-time addressing or a clean equivalent.
2. Track minimum warmup windows per data source/factor before generating portfolio signals.
3. Attach analyzers outside strategy logic so research metrics do not contaminate decision code.
4. Treat multi-timeframe data as a first-class scheduling problem.
5. Support memory modes for large macro universes and long histories.

---

## Project 3: vn.py

### Files Read

- `vnpy/trader/engine.py`
- `vnpy/trader/event.py`
- `vnpy/event/engine.py`
- `vnpy/alpha/` directory listing and key files:
  - `alpha/dataset/template.py`
  - `alpha/dataset/processor.py`
  - `alpha/dataset/datasets/alpha_158.py`
  - `alpha/model/template.py`
  - `alpha/model/models/lgb_model.py`
  - `alpha/strategy/template.py`
  - `alpha/strategy/backtesting.py`
  - `alpha/strategy/strategies/equity_demo_strategy.py`

The requested `vnpy/app/cta_strategy/engine.py` and `vnpy/app/cta_strategy/template.py` files are not present in this checkout. No `vnpy/app/cta_strategy` directory was found. The report therefore analyzes the available core engine and `vnpy.alpha` architecture, and marks CTA-specific source observations as unavailable from this checkout.

### Core Architecture

vn.py separates the trading platform into:

- `EventEngine`: queue and thread based event dispatcher.
- `MainEngine`: gateway/app/engine registry and platform API facade.
- `OmsEngine`: order management system cache for ticks, orders, trades, positions, accounts, contracts, and quotes.
- App engines: optional functional engines plugged into `MainEngine`.
- Alpha package: research dataset, ML model, signal dataframe, portfolio backtesting, and target-position strategy template.

### Event Engine

`vnpy/event/engine.py` contains the real event engine:

```python
class Event:
    def __init__(self, type: str, data: Any = None) -> None

class EventEngine:
    def __init__(self, interval: int = 1) -> None
    def start(self) -> None
    def stop(self) -> None
    def put(self, event: Event) -> None
    def register(self, type: str, handler: HandlerType) -> None
    def unregister(self, type: str, handler: HandlerType) -> None
    def register_general(self, handler: HandlerType) -> None
    def unregister_general(self, handler: HandlerType) -> None
```

Architecture:

- One queue holds `Event` objects.
- One worker thread reads from the queue and dispatches by event type.
- One timer thread emits `EVENT_TIMER` at a fixed interval.
- Handlers can subscribe to a specific event type or to all event types.

`vnpy/trader/event.py` defines platform event names:

```python
EVENT_TICK = "eTick."
EVENT_TRADE = "eTrade."
EVENT_ORDER = "eOrder."
EVENT_POSITION = "ePosition."
EVENT_ACCOUNT = "eAccount."
EVENT_QUOTE = "eQuote."
EVENT_CONTRACT = "eContract."
EVENT_LOG = "eLog"
```

`MainEngine` starts an `EventEngine`, registers gateways and app engines, and exposes facade methods like:

```python
def connect(self, setting: dict, gateway_name: str) -> None
def subscribe(self, req: SubscribeRequest, gateway_name: str) -> None
def send_order(self, req: OrderRequest, gateway_name: str) -> str
def cancel_order(self, req: CancelRequest, gateway_name: str) -> None
def query_history(self, req: HistoryRequest, gateway_name: str) -> list[BarData]
```

`OmsEngine` subscribes to event types and updates state caches:

```python
def register_event(self) -> None:
    self.event_engine.register(EVENT_TICK, self.process_tick_event)
    self.event_engine.register(EVENT_ORDER, self.process_order_event)
    self.event_engine.register(EVENT_TRADE, self.process_trade_event)
```

### CTA Lifecycle

The requested CTA files are absent in this checkout, so the source cannot be verified here. In the present repository, the available strategy lifecycle is from `vnpy.alpha.strategy.template.AlphaStrategy`, not CTA.

For a macro engine redesign, the important available vn.py pattern is portfolio bar-slice strategy lifecycle:

```python
class AlphaStrategy(metaclass=ABCMeta):
    @abstractmethod
    def on_init(self) -> None

    @abstractmethod
    def on_bars(self, bars: dict[str, BarData]) -> None

    @abstractmethod
    def on_trade(self, trade: TradeData) -> None
```

This is portfolio-aware because `on_bars` receives a dictionary of all current bars by symbol, not one bar at a time.

### Alpha Strategies Versus CTA Strategies

Based on the available code:

- Alpha strategy is portfolio/cross-sectional:
  - receives `bars: dict[str, BarData]`
  - receives current prediction signal via `get_signal()`
  - tracks `pos_data` and `target_data` by symbol
  - emits target positions and lets the template calculate order diffs
- CTA strategy source is not available in this checkout, but CTA frameworks typically focus on symbol-level tick/bar callbacks and direct order methods.

The available alpha strategy is closer to a portfolio-level macro engine than a single-instrument CTA template.

### Signal and Execution Separation

`AlphaStrategy` explicitly separates signal from execution:

```python
def get_signal(self) -> pl.DataFrame:
    return self.strategy_engine.get_signal()

def set_target(self, vt_symbol: str, target: float) -> None:
    self.target_data[vt_symbol] = target

def execute_trading(self, bars: dict[str, BarData], price_add: float) -> None:
    self.cancel_all()
    for vt_symbol, bar in bars.items():
        target = self.get_target(vt_symbol)
        pos = self.get_pos(vt_symbol)
        diff = target - pos
        ...
```

The strategy decides target positions. The template handles:

- active order cancellation
- target-minus-position calculation
- close-before-open sequencing
- long/short order selection
- price adjustment from bar close

`EquityDemoStrategy` shows cross-sectional signal usage:

```python
def on_bars(self, bars: dict[str, BarData]) -> None:
    last_signal: pl.DataFrame = self.get_signal()
    last_signal = last_signal.sort("signal", descending=True)
    ...
    self.set_target(vt_symbol, buy_volume)
    self.execute_trading(bars, price_add=self.price_add)
```

### Alpha Dataset and Model

The alpha dataset is a Polars-based equivalent to Qlib's panel pipeline:

```python
class AlphaDataset:
    def add_feature(self, name: str, expression: str | pl.Expr | None = None, result: pl.DataFrame | None = None) -> None
    def set_label(self, expression: str) -> None
    def add_processor(self, task: str, processor: Callable[[pl.DataFrame], None]) -> None
    def prepare_data(self, filters: dict | None = None, max_workers: int | None = None) -> None
    def process_data(self) -> None
    def fetch_raw(self, segment: Segment) -> pl.DataFrame
    def fetch_infer(self, segment: Segment) -> pl.DataFrame
    def fetch_learn(self, segment: Segment) -> pl.DataFrame
```

It calculates expression factors in parallel using a spawn process pool, merges external feature result dataframes, filters component membership, and creates raw/infer/learn views.

`alpha/dataset/processor.py` mirrors Qlib:

```python
def process_cs_norm(df: pl.DataFrame, names: list[str], method: str) -> pl.DataFrame
def process_cs_rank_norm(df: pl.DataFrame, names: list[str]) -> pl.DataFrame
def process_robust_zscore_norm(df: pl.DataFrame, fit_start_time=None, fit_end_time=None, clip_outlier=True) -> pl.DataFrame
```

`alpha/dataset/datasets/alpha_158.py` ports Qlib Alpha158:

```python
class Alpha158(AlphaDataset):
    def __init__(self, df: pl.DataFrame, train_period, valid_period, test_period) -> None
```

It uses expression strings like:

```python
self.add_feature("ma_20", "ts_mean(close, 20) / close")
self.add_feature("corr_20", "ts_corr(close, ts_log(volume + 1), 20)")
self.set_label("ts_delay(close, -3) / ts_delay(close, -1) - 1")
```

ML model interface:

```python
class AlphaModel(metaclass=ABCMeta):
    @abstractmethod
    def fit(self, dataset: AlphaDataset) -> None

    @abstractmethod
    def predict(self, dataset: AlphaDataset, segment: Segment) -> np.ndarray
```

LightGBM model:

```python
class LgbModel(AlphaModel):
    def fit(self, dataset: AlphaDataset) -> None
    def predict(self, dataset: AlphaDataset, segment: Segment) -> np.ndarray
```

### Key Design Patterns

1. Threaded event bus: event producers and consumers are decoupled.
2. Main engine facade: gateway-specific details are hidden behind platform methods.
3. OMS cache: latest state is kept in dictionaries keyed by IDs/symbols.
4. Polars factor dataset: expression-based features, parallel factor calculation, train/valid/test segments.
5. Target-position strategy template: signal generation and order execution are separated.

### Lessons for a Macro Portfolio Engine

1. Use event dispatch for live data/order/account updates and keep research code outside the event plumbing.
2. Keep an OMS-like current-state cache for portfolio, orders, fills, and latest macro/security data.
3. Prefer portfolio bar-slice callbacks for macro allocation, not single-symbol callbacks.
4. Let strategies set targets, then let a reusable execution template compute order diffs.
5. Use a columnar engine like Polars for large factor panels when Python/pandas becomes a bottleneck.

---

## Project 4: QuantConnect Lean

### Files Read

- `Algorithm/QCAlgorithm*.cs` files were located:
  - `QCAlgorithm.cs`
  - `QCAlgorithm.Framework.cs`
  - `QCAlgorithm.Framework.Python.cs`
  - `QCAlgorithm.History.cs`
  - `QCAlgorithm.Indicators.cs`
  - `QCAlgorithm.Plotting.cs`
  - `QCAlgorithm.Python.cs`
  - `QCAlgorithm.Trading.cs`
  - `QCAlgorithm.Universe.cs`
- Data directory structure under `Common/Data`
- Alpha directories:
  - `Algorithm/Alphas`
  - `Algorithm.Framework/Alphas`
  - `Common/Algorithm/Framework/Alphas`
- Portfolio directories:
  - `Algorithm/Portfolio`
  - `Algorithm.Framework/Portfolio`

### Core Architecture

Lean has two modes:

- Classic algorithm mode: user writes `Initialize()` and `OnData(Slice data)`.
- Algorithm Framework mode: separate models for universe selection, alpha, portfolio construction, risk management, and execution.

The framework pipeline in `QCAlgorithm.Framework.cs` is the most useful architecture reference:

```python
UniverseSelection -> Alpha -> PortfolioConstruction -> RiskManagement -> Execution
```

In C# source:

```csharp
public IUniverseSelectionModel UniverseSelection { get; set; }
public IAlphaModel Alpha { get; set; }
public InsightManager Insights { get; private set; }
public IPortfolioConstructionModel PortfolioConstruction { get; set; }
public IExecutionModel Execution { get; set; }
public IRiskManagementModel RiskManagement { get; set; }
```

On every data slice:

```csharp
public void OnFrameworkData(Slice slice)
```

It:

1. Refreshes universes when due.
2. Steps the insight manager.
3. Calls `Alpha.Update(this, slice)`.
4. Initializes and stores generated insights.
5. Calls portfolio construction to create targets.
6. Lets risk management override targets.
7. Calls execution with risk-adjusted targets.

### Alpha Streams Architecture

Lean's "Alpha Streams" concept is represented by `Insight` objects and alpha source model metadata.

Alpha model interface:

```csharp
public interface IAlphaModel : INotifiedSecurityChanges
{
    IEnumerable<Insight> Update(QCAlgorithm algorithm, Slice data);
}
```

`Insight` is a typed alpha prediction:

```csharp
public class Insight
{
    public Guid Id { get; protected set; }
    public string SourceModel { get; set; }
    public DateTime GeneratedTimeUtc { get; set; }
    public DateTime CloseTimeUtc { get; set; }
    public Symbol Symbol { get; private set; }
    public InsightType Type { get; private set; }
    public InsightDirection Direction { get; private set; }
    public TimeSpan Period { get; internal set; }
    public double? Magnitude { get; private set; }
    public double? Confidence { get; private set; }
    public double? Weight { get; private set; }
}
```

This is an excellent target shape for macro alpha:

- asset/country/sector symbol
- direction
- forecast horizon
- magnitude
- confidence
- desired weight
- model source
- expiry

`CompositeAlphaModel` supports multiple alpha sources:

```csharp
public class CompositeAlphaModel : AlphaModel
{
    public override IEnumerable<Insight> Update(QCAlgorithm algorithm, Slice data)
    public void AddAlpha(IAlphaModel alphaModel)
}
```

It sets `SourceModel` when missing, enabling attribution by signal family.

`AlphaStreamsPortfolioConstructionModel` is a placeholder/base in this checkout:

```csharp
public class AlphaStreamsPortfolioConstructionModel : IPortfolioConstructionModel
{
    public virtual decimal GetAlphaWeight(string alphaId)
    public virtual IEnumerable<IPortfolioTarget> CreateTargets(QCAlgorithm algorithm, Insight[] insights)
}
```

The broader architecture still clearly treats alpha streams as source-attributed `Insight`s consumed by a portfolio model.

### Alpha Generation Versus Portfolio Construction

Lean's separation is explicit:

```csharp
var insightsEnumerable = Alpha.Update(this, slice);
...
var targetsEnumerable = PortfolioConstruction.CreateTargets(this, insights);
...
var riskTargetOverridesEnumerable = RiskManagement.ManageRisk(this, targets);
...
Execution.Execute(this, riskAdjustedTargets);
```

Portfolio interface:

```csharp
public interface IPortfolioConstructionModel : INotifiedSecurityChanges
{
    IEnumerable<IPortfolioTarget> CreateTargets(QCAlgorithm algorithm, Insight[] insights);
}
```

Base portfolio construction:

```csharp
public class PortfolioConstructionModel : IPortfolioConstructionModel
{
    public virtual IEnumerable<IPortfolioTarget> CreateTargets(QCAlgorithm algorithm, Insight[] insights)
    protected virtual List<Insight> GetTargetInsights()
    protected virtual bool ShouldCreateTargetForInsight(Insight insight)
    protected virtual Dictionary<Insight, double> DetermineTargetPercent(List<Insight> activeInsights)
    protected virtual bool IsRebalanceDue(Insight[] insights, DateTime algorithmUtc)
}
```

The base model:

- checks if a rebalance is due
- retrieves latest active insight per symbol
- converts active insights to target percents
- creates `PortfolioTarget.Percent`
- emits flatten targets for symbols whose insights expired

Example equal weighting model:

```csharp
protected override Dictionary<Insight, double> DetermineTargetPercent(List<Insight> activeInsights)
```

It counts active non-flat insights and assigns equal long/short weights, respecting portfolio bias.

### Multi-Asset and Multi-Timeframe Handling

Lean handles multi-asset data through `Slice`:

```csharp
public class Slice : ExtendedDictionary<Symbol, dynamic>, IEnumerable<KeyValuePair<Symbol, BaseData>>
{
    public TradeBars Bars { get; }
    public QuoteBars QuoteBars { get; }
    public Ticks Ticks { get; }
    public OptionChains OptionChains { get; }
    public FuturesChains FuturesChains { get; }
    public Splits Splits { get; }
    public Dividends Dividends { get; }
}
```

This gives each algorithm/model one synchronized time-step object that may contain bars, ticks, options, futures, corporate actions, and custom data.

Multi-timeframe handling is done with subscriptions, consolidators, indicators, and universe settings:

- `QCAlgorithm.Universe.cs` manages universe additions and settings.
- Alpha models use `algorithm.ResolveConsolidator(symbol, resolution)`.
- `EmaCrossAlphaModel` registers fast and slow consolidators for each symbol and warms indicators.
- `HistoricalReturnsAlphaModel` warms indicators using `algorithm.History(...).PushThrough(...)`.

Relevant signatures:

```csharp
Consolidator = algorithm.ResolveConsolidator(security.Symbol, resolution);
algorithm.SubscriptionManager.AddConsolidator(security.Symbol, Consolidator);
algorithm.RegisterIndicator(security.Symbol, ROC, Consolidator);
algorithm.History(addedSymbols, _lookback, _resolution).PushThrough(...)
```

### Data Directory Structure

Important Lean data modules:

- `Common/Data/Market`: `TradeBar`, `QuoteBar`, `Tick`, chains, splits, dividends, delistings.
- `Common/Data/UniverseSelection`: universe data, coarse/fine fundamentals, ETF constituents, options/futures chain universe data.
- `Common/Data/Fundamental`: fundamental data model and generated fields.
- `Common/Data/Auxiliary`: map files, factor files, corporate factor providers.
- `Common/Data/Consolidators`: multi-timeframe aggregation.
- `Common/Data/Custom`: custom data integrations.
- `Common/Data/Shortable`: short availability models.

### Key Design Patterns

1. Model pipeline: universe, alpha, portfolio, risk, execution are independent contracts.
2. Insight object: alpha is typed, attributed, time-bounded, and scoreable.
3. Active insight manager: portfolio construction uses active, unexpired insights.
4. Target-based portfolio construction: portfolio outputs desired holdings, not orders.
5. Slice-based data delivery: all data for a time step is delivered as a unified object.

### Lessons for a Macro Portfolio Engine

1. Make alpha output a typed forecast object with horizon, confidence, magnitude, weight, and source model.
2. Use a portfolio construction layer that consumes active forecasts and emits target weights.
3. Put risk after portfolio construction and before execution so it can override targets.
4. Track insight expiry and flatten stale positions automatically.
5. Use a unified time-slice object for multi-asset macro data, rates, futures, ETFs, FX, and economic releases.

---

## Cross-Project Design Recommendations for a Portfolio-Level Macro Quant Engine

### Recommended Architecture

```text
Raw Data Sources
    -> Calendar/Entity Alignment
    -> Factor Expression Engine
    -> Processor Pipelines
        -> raw panel
        -> inference panel
        -> learning panel
    -> Model/Signal Layer
    -> Forecast/Insight Store
    -> Portfolio Construction
    -> Risk Overlay
    -> Target Execution
    -> Broker/OMS/Event Bus
    -> Analyzer/Attribution Layer
```

### Core Contracts to Implement

```python
class Factor:
    name: str
    expression: str
    group: str
    required_fields: list[str]
    lookback: int
```

```python
class Processor:
    def fit(self, panel, start, end): ...
    def transform(self, panel): ...
    @property
    def inference_safe(self) -> bool: ...
```

```python
class Forecast:
    entity: str
    timestamp: datetime
    horizon: timedelta
    direction: int
    magnitude: float | None
    confidence: float | None
    weight: float | None
    source_model: str
    expires_at: datetime
```

```python
class AlphaModel:
    def fit(self, dataset): ...
    def predict(self, dataset, segment) -> list[Forecast]: ...
```

```python
class PortfolioConstructionModel:
    def create_targets(self, forecasts, portfolio_state, market_state) -> dict[str, float]: ...
```

```python
class RiskModel:
    def adjust_targets(self, targets, portfolio_state, risk_state) -> dict[str, float]: ...
```

```python
class ExecutionModel:
    def execute(self, targets, portfolio_state, market_state) -> list[OrderRequest]: ...
```

### Specific Patterns to Adopt

1. From Qlib: expression-based factors and separate infer/learn processor chains.
2. From Qlib/vn.py: cross-sectional rank normalization by timestamp.
3. From Backtrader: lifecycle hooks and analyzers as plug-ins.
4. From vn.py: event bus plus OMS state cache.
5. From vn.py: target-position strategy execution template.
6. From Lean: `Insight`-like forecast objects and active insight expiry.
7. From Lean: portfolio/risk/execution model separation.
8. From Lean: unified `Slice` for synchronized multi-asset data.

### Anti-Patterns to Avoid

1. Do not let strategies directly mix factor calculation, model inference, allocation, risk limits, and order execution.
2. Do not train processors on full history or test periods.
3. Do not store predictions without timestamp/entity/source metadata.
4. Do not let stale signals remain active indefinitely.
5. Do not encode cross-sectional portfolio logic inside single-asset callbacks.

### Macro-Specific Adaptation

For a macro portfolio engine, replace "instrument universe" with a richer entity graph:

- tradable instruments: futures, ETFs, FX, rates, commodities
- macro entities: country, region, curve, sector, central bank, inflation basket
- mappings: factor entity to tradable proxy
- calendars: exchange calendars plus economic release calendars
- horizons: nowcast, 1W, 1M, 3M, 12M

Qlib-style factor expressions should operate over aligned panels, while Lean-style insights should express the final forecast against tradable targets.

Recommended pipeline:

1. Calculate raw macro and market factors.
2. Normalize by relevant cross-section:
   - countries
   - currencies
   - yield curves
   - equity indices
   - commodities
   - all risk assets only when economically meaningful
3. Generate model forecasts with horizon and confidence.
4. Convert forecasts into desired risk exposures.
5. Apply macro risk overlays:
   - volatility target
   - drawdown control
   - concentration limits
   - liquidity limits
   - correlation clustering
   - event blackout rules
6. Execute target changes through an OMS/event layer.

## Appendix: High-Value Code Signatures

### Qlib

```python
class Processor(Serializable):
    def fit(self, df: pd.DataFrame = None)
    def __call__(self, df: pd.DataFrame)
    def is_for_infer(self) -> bool
    def readonly(self) -> bool
```

```python
class CSRankNorm(Processor):
    def __call__(self, df):
        t = df[cols].groupby("datetime", group_keys=False).rank(pct=True)
        t -= 0.5
        t *= 3.46
```

```python
class DataHandlerLP(DataHandler):
    def process_data(self, with_fit: bool = False)
```

```python
class Model(BaseModel):
    def fit(self, dataset: Dataset, reweighter: Reweighter)
    def predict(self, dataset: Dataset, segment: Union[Text, slice] = "test") -> object
```

### Backtrader

```python
class LineBuffer(LineSingle):
    def __getitem__(self, ago)
    def __setitem__(self, ago, value)
    def forward(self, value=NAN, size=1)
    def qbuffer(self, savemem=0, extrasize=0)
```

```python
class Strategy(...):
    def start(self)
    def stop(self)
    def notify_order(self, order)
    def notify_trade(self, trade)
```

```python
class Returns(TimeFrameAnalyzerBase):
    def start(self)
    def stop(self)
    def _on_dt_over(self)
```

### vn.py

```python
class EventEngine:
    def start(self) -> None
    def stop(self) -> None
    def put(self, event: Event) -> None
    def register(self, type: str, handler: HandlerType) -> None
```

```python
class AlphaDataset:
    def add_feature(...)
    def prepare_data(...)
    def process_data(...)
    def fetch_infer(...)
    def fetch_learn(...)
```

```python
class AlphaStrategy:
    def on_init(self) -> None
    def on_bars(self, bars: dict[str, BarData]) -> None
    def on_trade(self, trade: TradeData) -> None
    def execute_trading(self, bars: dict[str, BarData], price_add: float) -> None
```

### Lean

```csharp
public interface IAlphaModel : INotifiedSecurityChanges
{
    IEnumerable<Insight> Update(QCAlgorithm algorithm, Slice data);
}
```

```csharp
public class Insight
{
    public Symbol Symbol { get; private set; }
    public InsightDirection Direction { get; private set; }
    public TimeSpan Period { get; internal set; }
    public double? Magnitude { get; private set; }
    public double? Confidence { get; private set; }
    public double? Weight { get; private set; }
    public string SourceModel { get; set; }
}
```

```csharp
public interface IPortfolioConstructionModel : INotifiedSecurityChanges
{
    IEnumerable<IPortfolioTarget> CreateTargets(QCAlgorithm algorithm, Insight[] insights);
}
```

```csharp
public void OnFrameworkData(Slice slice)
{
    var insights = Alpha.Update(this, slice).ToArray();
    ProcessInsights(insights);
}
```
