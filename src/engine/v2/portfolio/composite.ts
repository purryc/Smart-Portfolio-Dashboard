import type { Insight, PortfolioConstructionModel, Slice, TargetWeight } from '../core/slice.ts';
import type { PortfolioHoldingInput } from '../../types.ts';

type Scope = 'all' | 'layer1' | 'layer2' | 'layer3' | 'layer4';

const layerForScope = (scope: Scope) => scope === 'all' ? null : Number(scope.replace('layer', '')) as 1 | 2 | 3 | 4;

export class CompositePortfolioConstruction implements PortfolioConstructionModel {
  name = 'composite';

  constructor(private readonly subModels: Array<{ model: PortfolioConstructionModel; scope: Scope }>) {}

  async build(insights: Insight[], current: PortfolioHoldingInput[], slice: Slice): Promise<TargetWeight[]> {
    const merged = new Map<string, TargetWeight>();
    for (const { model, scope } of this.subModels) {
      const wantedLayer = layerForScope(scope);
      const targets = await model.build(insights, current, slice);
      for (const target of targets) {
        if (wantedLayer && target.layer !== wantedLayer) continue;
        const key = target.ticker;
        const existing = merged.get(key);
        if (!existing) {
          merged.set(key, { ...target, construction_model: `${this.name}:${target.construction_model}` });
          continue;
        }
        merged.set(key, {
          ...existing,
          target_pct: existing.target_pct + target.target_pct,
          source_insights: Array.from(new Set([...existing.source_insights, ...target.source_insights])),
        });
      }
    }
    return [...merged.values()].sort((a, b) => b.target_pct - a.target_pct);
  }
}

