Context: Jev Model Overview
1. Core Identity & Paradigm

Developer: TypeSafe AI (founded by former OpenAI researcher Diogo Almeida).

Core Philosophy: A "System One" decision model (inspired by Daniel Kahneman's fast, instinctive thinking).

Key Characteristic: Non-generative by design. It does not generate prose, natural language, or freeform text ("cannot write a single word"). It functions as a semantic if statement built specifically for programmatic consumption.

2. Input & Output Contract

Input: Unstructured text or arbitrary structured JSON data, paired with a set of pre-defined, typed questions/options.

Output: Pre-defined categorical selections or numerical outputs accompanied by statistically calibrated probabilities (via RLCD - Reinforcement Learning from Calibrated Decisions).

Guarantees: Strict type safety (100% schema enforcement at the protocol level, avoiding JSON parse errors or structural hallucinations). Note: Type safety ensures format validity, not factual infallibility.

3. Performance & Economics

Latency: Tens to low hundreds of milliseconds (parallel evaluation in a single forward pass without autoregressive token-by-token generation).

Cost: Extremely low relative to frontier LLMs (~$0.042 / 1M input tokens).

4. Primary Use Cases in Agent Workflows

Tool Guardrails / Pre-execution Checks: Instant safety/permission gating before executing sensitive bash commands, API calls, or DB mutations.

Semantic Routing & Dispatch: Fast classification of user intents to route to specialized agents, smaller models, or deep-reasoning models.

Deterministic Risk & Compliance Scoring: Validating payload compliance against policies using calibrated threshold gating (e.g., auto-approve if probability > 0.95; escalate if < 0.80).

Context Pruning: Filtering and trimming long-horizon agent execution logs.

5. Boundaries & What It CANNOT Do

No generative tasks: Cannot write code, summarize text, or draft responses.

No complex/causal reasoning: Poor fit for multi-step math, exact logic chains, or temporal arithmetic.

No internal chain-of-thought: Returns decision probabilities directly without explanatory trace.
