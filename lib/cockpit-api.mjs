// The cockpit's JSON routes (ADR 0011): what the page's buttons do. Each action is logged as `#<n> cockpit: <what>`.

/** @typedef {import('./cockpit-types.mjs').CockpitRoute} CockpitRoute */

/**
 * The routes the cockpit server answers, keyed like `'POST /api/runs/:issue/stop'`.
 * @param {{ cfg: object, gh: object, board: { stop: (issue: number) => boolean }, log: (line: string) => void, ws: object }} deps
 *   `cfg`, `gh` and `ws` are for later routes
 * @returns {Record<string, CockpitRoute>}
 */
export function cockpitRoutes({ board, log }) {
  return {
    // What `k` does in the terminal: stops the run's session, and the run parks with "stopped by you".
    'POST /api/runs/:issue/stop': ({ params }) => {
      const { issue } = params;
      if (!board.stop(issue)) return { status: 409, body: { error: `#${issue} has no session running` } };
      log(`#${issue} cockpit: stopped`);
      return { status: 200, body: { stopped: issue } };
    },
  };
}
