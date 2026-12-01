import type { EcsSystem, World } from '../engine/ecs';

export interface InteractionSystemOptions {
  consumeInteractPressed: () => boolean;
  onHoverPlotChange: (plotId: string | null) => void;
  onInteractPlot: (plotId: string) => void;
}

export function createInteractionSystem(options: InteractionSystemOptions): EcsSystem {
  let lastHoveredPlotId: string | null = null;

  return (world: World): void => {
    const interactPressed = options.consumeInteractPressed();

    const players = world.query('transform', 'playerControlled');
    const playerId = players[0];
    const playerTransform = playerId !== undefined ? world.getComponent(playerId, 'transform') : undefined;

    let closestPlotId: string | null = null;

    if (playerTransform !== undefined) {
      const interactables = world.query('transform', 'interactable');
      let bestDistSq = Number.POSITIVE_INFINITY;

      for (let i = 0; i < interactables.length; i++) {
        const entityId = interactables[i];
        if (entityId === undefined) {
          continue;
        }
        const transform = world.getComponent(entityId, 'transform');
        const interactable = world.getComponent(entityId, 'interactable');
        if (transform === undefined || interactable === undefined) {
          continue;
        }

        const dx = transform.x - playerTransform.x;
        const dz = transform.z - playerTransform.z;
        const distSq = dx * dx + dz * dz;
        const maxDistSq = interactable.radius * interactable.radius;

        if (distSq <= maxDistSq && distSq < bestDistSq) {
          bestDistSq = distSq;
          closestPlotId = interactable.plotId;
        }
      }
    }

    if (closestPlotId !== lastHoveredPlotId) {
      lastHoveredPlotId = closestPlotId;
      options.onHoverPlotChange(closestPlotId);
    }

    if (interactPressed && closestPlotId !== null) {
      options.onInteractPlot(closestPlotId);
    }
  };
}
