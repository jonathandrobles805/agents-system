// Product analytics: PostHog `capture` and Segment, Mixpanel and Amplitude
// `track`. Each call emits an event: node named by its literal string or by the
// constant that holds it; a call whose name is neither is an unknown-name.
import { findStringConstants, matchParen, splitArgs } from '../extract.js';
import { packageRoots } from './routes-engine.js';

const SDKS = [
  'posthog-js', 'posthog-node', 'posthog-react-native', '@segment/analytics-next', '@segment/analytics-node', 'analytics-node',
  'mixpanel', 'mixpanel-browser', 'amplitude-js', '@amplitude/analytics-browser', '@amplitude/analytics-node',
];
// recv.capture(, recv().track(, recv?.capture(, or a bare capture( / track(.
const CALL = /(?:([\w$]+)\s*(?:\(\s*\))?\s*\??\.|(?<![\w$.?]))\s*(capture|track)\s*\(/g;
const SDK_NAME = /posthog|analytics|segment|mixpanel|amplitude/i;
const LITERAL = /^(['"`])([^'"`$\n]+)\1$/;
// SIGNED_UP, Events.SignedUp, EVENTS.SIGNED_UP: a name that reads as a constant.
const CONSTANT = /^(?:[A-Z][A-Z0-9_]*|[A-Z][\w$]*(?:\.[\w$]+)+)$/;

export default {
  id: 'analytics',
  version: 1,
  detect(ctx) {
    const { roots } = packageRoots(ctx, SDKS);
    return roots.size ? [...roots.values()] : null;
  },
  produce(ctx) {
    const out = { nodes: {}, edges: [], unresolved: [] };
    for (const f of ctx.files) {
      const code = ctx.code(f);
      if (!code || ctx.isTest(f) || !/\b(?:capture|track)\s*\(/.test(code)) continue;
      const imports = ctx.imports(f);
      const consts = findStringConstants(code);
      // A constant's value from this file or the file it is imported from; else its own name.
      const valueOf = (name) => {
        if (consts.has(name)) return consts.get(name);
        const imp = imports.get(name);
        const from = imp && ctx.resolve(f, imp.spec).map((t) => ctx.code(t) && findStringConstants(ctx.code(t)).get(imp.imported)).find(Boolean);
        return from || name;
      };
      const nameOf = (text) => LITERAL.exec(text)?.[2] ?? (CONSTANT.test(text) ? valueOf(text) : null);
      for (const m of code.matchAll(CALL)) {
        const [, recv, fn] = m;
        if (recv && !SDK_NAME.test(recv)) continue;
        const open = m.index + m[0].length - 1;
        const args = splitArgs(code, open, matchParen(code, open)).map((a) => a.text);
        // Or the `event` property of an object argument: track({ userId, event: 'x' }).
        const props = args.filter((a) => a[0] === '{').flatMap((a) => splitArgs(a, 0, matchParen(a, 0)).map((p) => p.text));
        const prop = props.map((p) => /^event\s*:\s*([\s\S]+)$/.exec(p)?.[1]).find(Boolean);
        const name = (args[0] && nameOf(args[0])) ?? (prop && nameOf(prop));
        const at = `${f}:${ctx.lineOf(f)(m.index)}`;
        if (name) {
          out.nodes[`event:${name}`] = { kind: 'event' };
          out.edges.push({ from: f, to: `event:${name}`, type: 'emits', at, confidence: 0.9 });
        } else if (recv || SDKS.includes(imports.get(fn)?.spec)) {
          out.unresolved.push({ from: f, kind: 'unknown-name', at, detail: `analytics event name built at runtime (${fn})` });
        }
      }
    }
    return out;
  },
};
