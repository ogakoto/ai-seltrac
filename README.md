# ai-seltrac

Seltrac-style CBTC sandbox. The logical guideway is a Hin Keng and Diamond Hill slice. Each scissor is two directed crossings, and the movement-authority scan follows a commanded GD without turning back through a crossover.

- Spec: [docs/hin-keng-diamond-hill-guideway.md](docs/hin-keng-diamond-hill-guideway.md)
- Schema: [schema/guideway.schema.json](schema/guideway.schema.json)
- Instance: [schema/hin-keng-diamond-hill.guideway.json](schema/hin-keng-diamond-hill.guideway.json)
- Library: `src/Seltrac.Guideway` (.NET 10)
- Geographic alignment runner POCs:
  - [`poc/eal-track-sim`](poc/eal-track-sim) — NSL / CES scissors
  - [`poc/tml-track-sim`](poc/tml-track-sim) — separated TML Up/Down (+ auto xovers); see ANALYSIS.md

Alignment CSVs / ANALYSIS / prebuilt network JSON are proprietary: OK in
**private** git; exclude from public publish. TML POCs: use `npm run build:public`
for redistributable `dist/` (stub geometry); never ship CSV or private prebuilt
`dist/`. Do not disclose or use for training outside this project.

```bash
dotnet test
```

```bash
cd poc/eal-track-sim && npm install && npm run dev
# or
cd poc/tml-track-sim && npm install && npm run dev
```
