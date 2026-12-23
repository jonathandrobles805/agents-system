# Skill rule book diagram

Blue = AI, purple = script, yellow = you, green = result, red = fix. A dashed border means hard skills only.

## Phase 1: Discover
```mermaid
flowchart LR
  A["1. Goal"]:::you --> B{"Hard skill?"}:::you
  B -- Yes --> C["Research: facts and what others use"]:::hard --> D(["Proven facts"]):::result
  B -- No --> E(["Go to phase 2"]):::result
  D --> E
  classDef ai fill:#cfe5ff,stroke:#378add,color:#042c53
  classDef hard fill:#cfe5ff,stroke:#378add,color:#042c53,stroke-dasharray:5 4,stroke-width:2px
  classDef you fill:#ffeeba,stroke:#ba7517,color:#412402
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
```

## Phase 2: Design
```mermaid
flowchart LR
  A["Architecture"]:::hard --> B["2. Plan"]:::ai --> C["3. Part cards, then cut waste"]:::ai --> D["Plan check by another AI"]:::hard
  D --> E{"You approve?"}:::you
  E -- Yes --> F(["Approved plan"]):::result
  E -- No --> G["Fix the plan"]:::fix --> B
  classDef ai fill:#cfe5ff,stroke:#378add,color:#042c53
  classDef hard fill:#cfe5ff,stroke:#378add,color:#042c53,stroke-dasharray:5 4,stroke-width:2px
  classDef you fill:#ffeeba,stroke:#ba7517,color:#412402
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
  classDef fix fill:#ffcfc5,stroke:#d85a30,color:#4a1b0c
```

## Phase 3: Build (repeat for each part)
```mermaid
flowchart LR
  A["4. Evals"]:::ai --> B["5. Script and 6. tests, if needed"]:::script --> C["7. SKILL.md and 8. extra files"]:::ai --> D{"9. Checks pass?"}:::script
  D -- Yes --> E{"You say next?"}:::you
  D -- No --> F["Fix one cause"]:::fix --> D
  E -- Yes --> G(["Part done"]):::result
  E -- No --> F
  classDef ai fill:#cfe5ff,stroke:#378add,color:#042c53
  classDef script fill:#dcd3ff,stroke:#7f77dd,color:#26215c
  classDef you fill:#ffeeba,stroke:#ba7517,color:#412402
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
  classDef fix fill:#ffcfc5,stroke:#d85a30,color:#4a1b0c
```

## Phase 4: Finish
```mermaid
flowchart LR
  A["10. Test the whole skill"]:::ai --> B{"All pass?"}:::script
  B -- Yes --> C{"Works on a real job?"}:::you
  B -- No --> D["Fix it"]:::fix --> A
  C -- Yes --> F["Look for wasted time"]:::ai --> E(["Skill finished"]):::result
  C -- No --> D
  classDef ai fill:#cfe5ff,stroke:#378add,color:#042c53
  classDef script fill:#dcd3ff,stroke:#7f77dd,color:#26215c
  classDef you fill:#ffeeba,stroke:#ba7517,color:#412402
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
  classDef fix fill:#ffcfc5,stroke:#d85a30,color:#4a1b0c
```
