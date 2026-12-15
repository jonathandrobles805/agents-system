// Path patterns used everywhere in the factory.
//   **   any number of folders (including none)
//   *    anything inside one folder name
//   ?    one character
//   !    at the start: exclude what this pattern matches
// Paths are always repo-relative and use forward slashes.

const cache = new Map();

export function globToRegex(glob) {
  if (cache.has(glob)) return cache.get(glob);
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if ('\\^$+.()|{}[]'.includes(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
  }
  const compiled = new RegExp('^' + re + '$');
  cache.set(glob, compiled);
  return compiled;
}

// A list of patterns matches a path when at least one plain pattern matches
// and no "!" pattern matches.
export function matchesAny(path, patterns) {
  let included = false;
  for (const p of patterns) {
    if (p.startsWith('!')) continue;
    if (globToRegex(p).test(path)) {
      included = true;
      break;
    }
  }
  if (!included) return false;
  for (const p of patterns) {
    if (p.startsWith('!') && globToRegex(p.slice(1)).test(path)) return false;
  }
  return true;
}

export function normalizePath(p) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}
