# ai-seltrac

Seltrac-style CBTC sandbox. The logical guideway is a Hin Keng and Diamond Hill slice. Each scissor is two directed crossings, and the movement-authority scan follows a commanded GD without turning back through a crossover.

- Spec: [docs/hin-keng-diamond-hill-guideway.md](docs/hin-keng-diamond-hill-guideway.md)
- Schema: [schema/guideway.schema.json](schema/guideway.schema.json)
- Instance: [schema/hin-keng-diamond-hill.guideway.json](schema/hin-keng-diamond-hill.guideway.json)
- Library: `src/Seltrac.Guideway` (.NET 10)
- Geographic alignment runner POC: [`poc/eal-track-sim`](poc/eal-track-sim) (browser; reconstructs `EAL_Down_HUH` and drives a train on chainage)

```bash
dotnet test
```

```bash
cd poc/eal-track-sim && npm install && npm run dev
```
