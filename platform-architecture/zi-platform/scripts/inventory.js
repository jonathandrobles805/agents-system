// inventory.js: what exists in a project, sorted by kind, and what nobody has explained yet. Used by the picture; no AI.
//
// It starts from everything in the code, not from a list of questions: each outside package and file type is sorted into a
// kind, and what does not fit is shown as unexplained. That is how it finds parts nobody thought to ask about.

import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { codeLanguage } from './inspect_project.js';
import { checkCode, loadGuard } from './check_proof.js';
import { lineOf, readable } from './links.js';
import { TEST } from './screens.js';
import { folderOf } from './store.js';

const { posix } = path;

// Kind of outside package -> its names. A new package that shows up as unexplained is added here, in one place.
const PACKAGES = {
  tables: /^(pg|postgres|mysql2?|better-sqlite3|sqlite3?|mongodb|mongoose|pymongo|prisma|@prisma\/.*|typeorm|sequelize(-typescript)?|knex|kysely.*|drizzle-orm|@neondatabase\/.*|@supabase\/.*|@planetscale\/.*|sqlalchemy|flask_sqlalchemy|psycopg2?|asyncpg|peewee|@clickhouse\/.*|@elastic\/.*|elasticsearch|dexie|idb|expo-sqlite|@libsql\/.*|firebase.*|@firebase\/.*|alembic|flask_alembic|treebeard|mptt|django_mptt|@react-native-firebase\/.*)$/i,
  cache: /^(redis|ioredis|@redis\/.*|@upstash\/redis|memcached|lru-cache|keyv|@keyv\/.*|cachetools|django_redis|flask_caching|cache-manager)$/i,
  jobs: /^(bull|bullmq|kafkajs|amqplib|node-cron|cron|croner|agenda|bee-queue|nats|inngest|@trigger\.dev\/.*|@temporalio\/.*|@google-cloud\/(pubsub|tasks)|@aws-sdk\/client-(sqs|sns|eventbridge|lambda)|celery|kombu|dramatiq|rq|huey|apscheduler|graphile-worker|pg-boss|p-queue)$/i,
  live: /^(ws|socket\.io.*|isows|reconnecting-websocket|pusher(-js)?|ably|@hocuspocus\/.*|yjs|y-.*|partysocket|channels|sockjs.*|eventsource.*)$/i,
  login: /^(next-auth|@auth\/.*|better-auth|@better-auth\/.*|passport.*|jsonwebtoken|jwt|pyjwt|jose|oslo|arctic|lucia|bcrypt(js)?|@node-rs\/(bcrypt|argon2)|argon2|@simplewebauthn\/.*|otplib|speakeasy|@clerk\/.*|@auth0\/.*|@okta\/.*|@privy-io\/.*|@dynamic-labs\/.*|express-session|cookie-session|iron-session|allauth|authlib|flask_login|oauthlib|requests_oauthlib|social_django|@react-oauth\/.*|expo-auth-session|expo-local-authentication|@casl\/.*|passlib|mozilla_django_oidc|openid-client|@boxyhq\/.*|siwe|@solana\/wallet-standard.*|@better-fetch\/.*)$/i,
  payments: /^(stripe|@stripe\/.*|@paypal\/.*|braintree.*|adyen|@adyen\/.*|razorpay|@lemonsqueezy\/.*|@paddle\/.*|react-native-purchases|@polar-sh\/.*|authorizenet|@bivoglobal\/.*)$/i,
  blockchain: /^(viem|wagmi|@wagmi\/.*|ethers|@ethersproject\/.*|web3|ox|@solana\/.*|@solana-program\/.*|@coral-xyz\/.*|@metaplex.*|@noble\/.*|@scure\/.*|bip39|bip32|ed25519-.*|tweetnacl.*|bs58|@walletconnect\/.*|@reown\/.*|@rainbow-me\/.*|@metamask\/.*|@ethereumjs\/.*|@ledgerhq\/.*|@trezor\/.*|@polymarket\/.*|@uniswap\/.*|@jup-ag\/.*|@cosmjs\/.*|bitcoinjs-lib|bitcoin-.*|@mysten\/.*|@mystenlabs\/.*|@aptos-labs\/.*|aptos|near-api-js|@near-.*|@polkadot\/.*|starknet|@starknet-.*|tronweb|xrpl|@stellar\/.*|stellar-sdk|@ton\/.*|@tonconnect\/.*|algosdk|thirdweb|@thirdweb-dev\/.*|@biconomy\/.*|permissionless|@particle-network\/.*|web3-.*|helius-sdk|jito.*|gill|@kinobi.*|codama|@codama\/.*|siwe)$/i,
  security: /^(helmet|cors|csurf|sanitize-html|dompurify|isomorphic-dompurify|xss|express-rate-limit|@upstash\/ratelimit|rate-limiter-flexible|hash-wasm|crypto-js|cryptography|libsodium.*|@peculiar\/.*|corsheaders|server-only|requests_hardened|bleach|nh3|defusedxml|limits|flask_limiter|flask_wtf|@aws-sdk\/client-(kms|secrets-manager).*|@google-cloud\/(kms|secret-manager)|uint8arrays|@stablelib\/.*|react-native-keychain|expo-secure-store|expo-crypto|react-native-quick-crypto)$/i,
  ai: /^(openai|@anthropic-ai\/.*|anthropic|ai|@ai-sdk\/.*|langchain|@langchain\/.*|llamaindex|@google\/(generative-ai|genai)|cohere-ai|replicate|@modelcontextprotocol\/.*|@huggingface\/.*|transformers|torch|tiktoken|mcp|@mistralai\/.*)$/i,
  messages: /^(nodemailer|resend|@sendgrid\/.*|sendgrid|twilio|postmark|mailgun.*|@react-email\/.*|react-email|@slack\/.*|discord\.js|web-push|expo-notifications|@notifee\/.*|flask_mail|html2text|emails|@novu\/.*|expo-server-sdk|@aws-sdk\/client-ses.*|mjml|@mjml\/.*)$/i,
  measuring: /^(posthog-.*|posthog|@amplitude\/.*|mixpanel.*|@segment\/.*|@vercel\/(analytics|speed-insights)|@google-analytics\/.*|plausible.*|@rudderstack\/.*|web-vitals|@growthbook\/.*|launchdarkly.*|@launchdarkly\/.*|unleash.*|flags|@statsig\/.*|@umami\/node)$/i,
  watching: /^(@sentry\/.*|sentry_sdk|pino.*|winston.*|prom-client|prometheus_client|@opentelemetry\/.*|opentelemetry|dd-trace|ddtrace|newrelic|bunyan|debug|loglevel|structlog|loguru|@logtail\/.*|@datadog\/.*|consola|morgan)$/i,
  files_storage: /^(@aws-sdk\/(client-s3|s3-.*|lib-storage|cloudfront-signer|signature-.*|credential-.*)|aws-sdk|boto3|botocore|@google-cloud\/storage|@azure\/.*|minio|multer|busboy|uploadthing|@uploadthing\/.*|@vercel\/blob|storages|formidable|django_storages|google|react-dropzone)$/i,
  documents: /^(pdf-lib|pdfjs-dist|@libpdf\/.*|pdfkit|jspdf|@react-pdf\/.*|puppeteer.*|exceljs|xlsx|papaparse|csv-.*|openpyxl|reportlab|weasyprint|docx|mammoth|archiver|jszip|fflate|unzipper|sharp|jimp|pil|pillow|@napi-rs\/canvas|canvas|konva|react-konva|skia-canvas|qrcode.*|react-qr-code|jsqr|html2canvas|satori|@vercel\/og|tablib|import_export|@resvg\/.*|uqr)$/i,
  server: /^(express|fastify|@fastify\/.*|koa.*|@koa\/.*|hono|@hono\/.*|@hapi\/.*|@nestjs\/.*|django|djangorestframework|rest_framework|flask|fastapi|starlette|uvicorn|gunicorn|graphene.*|graphql|graphql-(?!tag|request|ws).*|@graphql-(?!codegen|typed).*|@apollo\/(?!client).*|apollo-server.*|@trpc\/.*|@ts-rest\/.*|trpc-.*|zod-openapi|@asteasolutions\/.*|body-parser|cookie-parser|compression|aiohttp|tornado|http-proxy.*|werkzeug|asgiref|django_filters|promise|ariadne|strawberry|haystack|cookie|h3|elysia|srvx|flask_.*|hono-rate-limiter|remix-hono|oscar)$/i,
  calls: /^(graphql-(tag|request|ws)|@graphql-(codegen|typed).*|@apollo\/client.*|apollo-.*|axios|got|ky|node-fetch|undici|cross-fetch|requests|httpx|urllib3|superagent|ofetch|swr|@tanstack\/(react-)?query.*|react-query|openapi-fetch|@connectrpc\/.*|@grpc\/.*|grpc)$/i,
  native: /^(react-native.*|@react-native.*|@react-navigation\/.*|expo.*|@expo\/.*|electron.*|@electron.*|@tauri-apps\/.*|webextension-polyfill|wxt|@wxt-dev\/.*|@crxjs\/.*|@types\/chrome|@capacitor\/.*|@shopify\/(react-native-.*|flash-list)|workbox-.*|plasmo|@plasmohq\/.*|rn-.*|@bsky\.app\/expo-.*)$/i,
  languages: /^(i18next.*|react-i18next|next-intl|react-intl|@formatjs\/.*|@lingui\/.*|@inlang\/.*|babel|django_countries|flask_babel.*|phonenumbers|phonenumberslite|phonenumber_field|libphonenumber-js|i18n-iso-countries|google-i18n-address|i18naddress)$/i,
  screens_kit: /^(react(-.*)?|preact|vue|svelte|solid-js|next|next-.*|nuxt|astro|@remix-run\/.*|remix.*|@react-router\/.*|@angular\/.*|@radix-ui\/.*|@headlessui\/.*|@floating-ui\/.*|lucide.*|@heroicons\/.*|@phosphor-icons\/.*|@tabler\/.*|@fortawesome\/.*|framer-motion|motion|motion\/.*|styled-components|@emotion\/.*|class-variance-authority|clsx|classnames|tailwind.*|@tailwindcss\/.*|cmdk|vaul|sonner|embla-.*|recharts|chart\.js|chartjs-.*|d3.*|@visx\/.*|@tiptap\/.*|lexical|@lexical\/.*|prosemirror-.*|@codemirror\/.*|codemirror.*|@monaco-editor\/.*|monaco-editor|@dnd-kit\/.*|@hello-pangea\/dnd|@tanstack\/(react-)?(table|virtual|router|form|devtools|start).*|input-otp|polished|colord|chroma-js|@mui\/.*|antd|@chakra-ui\/.*|@base-ui.*|@base_ui\/.*|@ark-ui\/.*|@formkit\/.*|@getoutline\/.*|outline-icons|mobx.*|zustand|jotai.*|redux.*|@reduxjs\/.*|recoil|valtio|immer|xstate|@xstate\/.*|nuqs|reselect|@storesjs\/.*|@react-aria\/.*|@react-stately\/.*|prop-types|fumadocs-.*|@react-spring\/.*|lottie-.*|swiper|downshift|focus-trap.*|katex|mermaid|shiki|prismjs|refractor|highlight\.js|marked|markdown-it.*|remark.*|rehype.*|unified|unist-.*|mdast-.*|turndown|widget_tweaks|flask_themes2|wtforms|crispy_forms|@excalidraw\/.*|roughjs|perfect-freehand|leaflet|mapbox-gl|maplibre-gl|@fontsource.*|geist|@atlaskit\/.*|tunnel-rat|sass|tailwindcss)$/i,
  checking: /^(zod.*|yup|joi|valibot|ajv.*|superstruct|io-ts|class-validator|class-transformer|pydantic.*|marshmallow|jsonschema|cerberus|@hookform\/.*|typebox|@sinclair\/typebox|arktype|validator|@t3-oss\/.*|@standard-schema\/.*|email_validator|is-.*|isbot)$/i,
  testing: /^(vitest|@vitest\/.*|jest.*|@jest\/.*|mocha|chai.*|sinon|pytest.*|unittest|factory|factory_boy|faker|@faker-js\/.*|@testing-library\/.*|@playwright\/.*|cypress.*|msw.*|nock|supertest|playwright|playwright-core|freezegun|vcr|responses|webtest|django_webtest|k6.*|jsdom|happy-dom|fake-indexeddb|detox|miniflare|django_test_migrations|before_after|@axe-core\/.*|axe-core|testcontainers.*|ts-jest|fast-check|preact-render-.*|playwright-.*|@cloudflare\/vitest-.*)$/i,
  previews: /^(@storybook\/.*|storybook.*|@chromatic-com\/.*|chromatic|eslint-plugin-storybook|@ladle\/.*)$/i,
  building: /^(jscpd|stylelint.*|@changesets\/.*|@commitlint\/.*|knip|syncpack|madge|dependency-cruiser|rimraf|concurrently|nodemon|patch-package|@size-limit\/.*|size-limit|typescript|ts-.*|tsx|tsup|tsdown|vite|vite-.*|@vitejs\/.*|webpack.*|rollup.*|@rollup\/.*|esbuild.*|@swc\/.*|swc.*|babel-.*|@babel\/.*|eslint.*|@eslint\/.*|typescript-eslint|@typescript-eslint\/.*|prettier.*|@trivago\/.*|oxlint|@biomejs\/.*|husky|lint-staged|turbo.*|nx|@nx\/.*|lerna|postcss.*|autoprefixer|dotenv.*|react-native-dotenv|commander|yargs.*|@inquirer\/.*|inquirer|prompts|chalk|ora|execa|zx|shelljs|glob|globby|fast-glob|cross-env|npm-run-all|setuptools|pkg_resources|click|metro.*|@next\/.*|@types\/.*|@cloudflare\/(vite|workers).*|wrangler|@vanilla-extract\/.*|critters|globals|cac|picocolors|kleur|@clack\/.*|terser.*|cssnano.*|magic-string|source-map.*|resolve|@pmmmwh\/.*|jscodeshift|recast|ast-types|@mdx-js\/.*|@svgr\/.*|vite-tsconfig-paths|serve-static|@formbricks\/(config|eslint|vite).*|@react-email\/render)$/i,
  helpers: /^(utility-types|fs-extra|history|http-errors|markupsafe|content-disposition|idna|charset_normalizer|lodash.*|es-toolkit.*|ramda|remeda|date-fns.*|dayjs|moment.*|luxon|@internationalized\/.*|uuid|nanoid|@paralleldrive\/.*|ulid.*|ts-pattern|p-.*|async|rxjs|eventemitter3|events|tslib|core-js.*|regenerator-runtime|semver|slugify|@sindresorhus\/.*|fractional-ind.*|bignumber\.js|big\.js|decimal\.js.*|bn\.js|js-cookie|js-yaml|yaml|toml|ini|qs|query-string|url-.*|use-.*|usehooks-ts|@uidotdev\/.*|ms|bytes|deep.*|fast-.*|dequal|object-.*|json5|superjson|devalue|serialize-.*|serialize-error|buffer|process|path-.*|mime.*|file-saver|base64-.*|hoist-.*|tiny-.*|tldts|ua-parser-js|ip.*|punycode|micromatch|minimatch|minimist|pluralize|change-case|text-.*|unicode-.*|emoji-.*|@emoji-mart\/.*|dateutil|pytz|six|attr|attrs|yaml_include|more_itertools|inflection|slugify|unidecode|text_unidecode|markdown|mistune|pygments|jinja2|lxml|bs4|beautifulsoup4|html5lib|cssselect|measurement|prices|babel|thenby|invariant|tiny-invariant|warn.*|assert|lz-string|pako|random-.*|seedrandom|mitt|nanostores|@nanostores\/.*|reflect-metadata|inversify|tsyringe|ecdsa|typing_extensions|dotenv|environ|decouple|dj_database_url|dj_email_url|django_cache_url|maxmind|geoip2|rfc3986|conditional-wrap|memoize.*|micro-memoize|proxy-memoize|copy-.*|clipboard.*|stable-.*|set-.*|node:.*)$/i,
};

const SECTIONS = [
  ['tables', 'Database tables and stored records'], ['apis', 'APIs: the doors other programs use'], ['server', 'Server frameworks'], ['cache', 'Fast temporary storage (cache)'],
  ['jobs', 'Work in the background: jobs and queues'], ['live', 'Live connections'], ['login', 'Login, sessions and passwords'], ['security', 'Protection and encryption'],
  ['roles', 'Who may do what: roles and checks in the code'], ['permissions', 'Permissions the app asks for (from its manifest)'], ['powers', 'Browser and device features the code uses'], ['payments', 'Payments'], ['blockchain', 'Blockchain and wallets'], ['ai', 'AI services'], ['messages', 'Email, messages and notifications'],
  ['addresses', 'Outside addresses in the code'], ['calls', 'Tools that call other systems'], ['settings', 'Settings read when it runs (names only)'], ['stored_on_device', "Data kept on the person's device"],
  ['files_storage', 'File uploads and file storage'], ['documents', 'Documents, images and exports'], ['measuring', 'Analytics and feature switches'], ['watching', 'Logs and error reports'],
  ['languages', 'Languages and regions'], ['checking', 'Checking of input'], ['native', 'Phone, desktop and browser-extension parts'], ['hosting', 'Hosting and automation'], ['testing', 'Tests'], ['previews', 'Screen previews (Storybook)'], ['commands', 'Commands to run, build and start'],
  ['screens_kit', 'What the screens are built with'], ['building', 'Tools to build the code'], ['helpers', 'Small helpers'],
];

// Known file types. Any other ending is shown as unexplained.
const FILES = /\.([cm]?[jt]sx?|py|pyi|java|kts?|scala|go|rs|rb|php|cs|swift|dart|exs?|vue|svelte|astro|c|h|cc|cpp|hpp|mm?|sql|prisma|graphqls?|gql|html?|css|scss|sass|less|json[c5]?|jsonl|ya?ml|toml|ini|cfg|conf|env|properties|xml|plist|lock|md|mdx|mdc|rst|txt|png|jpe?g|gif|webp|avif|svg|ico|icns|bmp|psd|mp[34]|webm|wav|ogg|mov|woff2?|ttf|otf|eot|pdf|docx?|xlsx?|csv|tsv|po|pot|mo|sh|bash|zsh|ps1|bat|cmd|gradle|jar|podspec|pbxproj|xcscheme|xcworkspacedata|xcconfig|storyboard|xib|entitlements|modulemap|strings|xcprivacy|patch|diff|map|snap|tf|tfvars|hcl|proto|sol|wasm|pem|crt|service|webmanifest|example|sample|template|tpl|j2|hbs|ejs|pug|erb|njk|liquid|twig|zip|gz|tgz|sample|log|http|bru|tsbuildinfo|editorconfig|npmrc|nvmrc|node-version|gitkeep|keep|excalidraw|fig)$/i;

const PYTHON_OWN = new Set(('__future__ _thread abc argparse array ast asyncio atexit base64 binascii bisect builtins bz2 calendar codecs collections colorsys concurrent configparser contextlib contextvars copy copyreg csv ctypes dataclasses datetime decimal difflib dis email enum errno faulthandler filecmp fileinput fnmatch fractions ftplib functools gc getpass gettext glob graphlib gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox math mimetypes mmap multiprocessing numbers operator os pathlib pdb pickle pkgutil platform plistlib pprint profile queue quopri random re readline resource runpy sched secrets select selectors shelve shlex shutil signal site smtplib socket socketserver sqlite3 ssl stat statistics string stringprep struct subprocess symtable sys sysconfig syslog tarfile telnetlib tempfile textwrap threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc types typing unicodedata urllib uu uuid venv warnings wave weakref webbrowser wsgiref xml xmlrpc zipfile zipimport zlib zoneinfo').split(' '));
const NODE_OWN = new Set(builtinModules);
const RULES_FOR = new Set(['javascript', 'typescript', 'python', 'java', 'kotlin', 'vue', 'svelte', 'astro', 'c', 'cpp', 'swift', 'dart']);

const HOSTING = /(^|\/)(Dockerfile[^/]*|(docker-)?compose[^/]*\.ya?ml|vercel\.json|netlify\.toml|fly\.toml|render\.ya?ml|railway\.(json|toml)|wrangler\.(toml|jsonc?)|app\.ya?ml|Procfile|serverless\.ya?ml|firebase\.json|cloudbuild\.ya?ml|Chart\.yaml|nginx\.conf|eas\.json|Jenkinsfile|\.gitlab-ci\.yml|azure-pipelines\.yml)$|\.tf$|^\.github\/workflows\/[^/]+\.ya?ml$|^\.(circleci|buildkite)\/.*\.ya?ml$|\.service$/;
// Not an outside service: names used only as labels, and examples.
const NOT_A_PLACE = /^(localhost$|127\.|0\.0\.0\.0|10\.|192\.168\.|(www\.)?w3\.org|schemas?\.|json-schema\.org|.*\.?example\.(com|org|net)|.*\.(test|local|localhost|invalid|internal)$|example$|.*\$)/;

// Pages to read: help, source code, social. The code hardly ever talks to these.
const ONLY_A_LINK = /^(docs?|help|support|blog|developers?|learn|www)\.|^(github\.com|gist\.github\.com|x\.com|twitter\.com|discord\.(gg|com)|youtu\.be|npmjs\.com|stackoverflow\.com|medium\.com|reddit\.com|.*\.?wikipedia\.org|reactjs\.org|react\.dev|nextjs\.org|.*\.?mozilla\.org|.*\.?ietf\.org)$/i;

export const kindOf = (name) => Object.keys(PACKAGES).find((k) => PACKAGES[k].test(name));

export function takeInventory(project, map, { checked = true } = {}) {
  const found = new Map(SECTIONS.map(([id]) => [id, new Map()]));
  const signs = new Map(); // section -> why there should be something, for "could not read"
  // Two APIs with one name in two files are two APIs; everything else is counted once, with the number of places.
  const add = (id, name, file, line, more = {}) => {
    const list = found.get(id);
    const key = id === 'apis' ? `${name}\0${file}` : name;
    const old = list.get(key);
    if (old) old.places += 1;
    else list.set(key, { name, file, line, places: 1, ...more });
  };
  const sign = (id, why) => { if (!signs.has(id)) signs.set(id, why); };

  // One reading of every file, with comments made blank where that is understood.
  // A schema can be larger than the limit for code (Saleor's is), and it is the best list there is, so it is read anyway.
  const files = map.files.filter((f) => !f.not_read || (/larger than/.test(f.not_read) && /\.(graphqls?|gql|prisma|sql)$/.test(f.path))).map((f) => {
    let raw;
    try { raw = fs.readFileSync(path.join(project, f.path), 'utf8'); } catch { return null; }
    const js = /\.[cm]?[jt]sx?$/.test(f.path);
    const python = f.path.endsWith('.py');
    let code = raw;
    if (js || python) ({ code } = readable(raw, python));
    else if (/\.(java|kts?|go|rs|swift|cs|scala|dart|php)$/.test(f.path)) code = raw.replace(/(^|[^:"'])\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, a) => (a ?? '') + m.slice((a ?? '').length).replace(/[^\n]/g, ' '));
    else if (f.path.endsWith('.sql')) code = raw.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
    return { path: f.path, code, js, python, test: TEST.test(f.path), uses: new Set((f.imports ?? []).map((i) => i.package).filter(Boolean)) };
  }).filter(Boolean);
  const live = files.filter((f) => !f.test);
  const each = (list, pattern, make) => { for (const f of list) for (const m of f.code.matchAll(pattern)) make(m, f, lineOf(f.code, m.index)); };
  const code = live.filter((f) => f.js || f.python || /\.(java|kts?|go|rs|swift|cs|rb|php|vue|svelte|astro|scala|dart|exs?)$/.test(f.path));

  // ---------- outside packages: each gets a kind, or is unexplained ----------
  const own = new Set(map.files.filter((f) => posix.basename(f.path) === 'package.json').map((f) => { try { return JSON.parse(fs.readFileSync(path.join(project, f.path), 'utf8')).name; } catch { return null; } }).filter(Boolean));
  const strange = new Map();
  for (const f of map.files) {
    const seen = new Set();
    for (const i of f.imports ?? []) {
      if (!i.package || i.resolved || seen.has(i.package) || own.has(i.package)) continue;
      seen.add(i.package);
      if (f.path.endsWith('.py') ? PYTHON_OWN.has(i.package) : NODE_OWN.has(i.package)) continue;
      const kind = kindOf(i.package);
      if (kind === 'tables') { if (!TEST.test(f.path)) sign('tables', `the code uses ${i.package}`); }
      else if (kind) add(kind, i.package, f.path, i.line);
      else if (strange.has(i.package)) strange.get(i.package).files += 1;
      else strange.set(i.package, { what: 'package', name: i.package, files: 1, file: f.path, line: i.line });
    }
  }
  // Packages that are listed but never imported still say what the project has: tools, types, and forgotten ones.
  const listed = new Set();
  for (const p of map.packages) {
    if (listed.has(p.name) || own.has(p.name) || TEST.test(p.file)) continue;
    listed.add(p.name);
    // A package named like a part of Node (buffer, events) is imported by its plain name, which the map takes for Node's own.
    if (NODE_OWN.has(p.name)) {
      const by = files.find((f) => f.js && new RegExp(`(?:from\\s*|import\\s*|require\\(\\s*)['"]${p.name}/?['"]`).test(f.code));
      if (by && kindOf(p.name)) {
        add(kindOf(p.name), p.name, by.path, lineOf(by.code, by.code.search(new RegExp(`['"]${p.name}/?['"]`))));
        continue;
      }
    }
    const kind = kindOf(p.name);
    if (kind ? found.get(kind).has(p.name) : strange.has(p.name)) continue;
    const how = 'listed in the package file; not imported by name';
    if (kind === 'tables') sign('tables', `${p.file} lists ${p.name}`);
    else if (kind) add(kind, p.name, p.file, p.line, { how });
    else if (!p.imported) strange.set(p.name, { what: 'package, listed only', name: p.name, files: 0, file: p.file, line: p.line });
  }
  const endings = new Map();
  for (const { path: p } of map.files) {
    const ending = posix.extname(p);
    if (!ending || FILES.test(p) || /(^|\/)\.[^/]+$/.test(p) || HOSTING.test(p)) continue;
    if (endings.has(ending)) endings.get(ending).files += 1;
    else endings.set(ending, { what: 'file type', name: ending, files: 1, file: p, line: 1 });
  }

  // ---------- tables ----------
  const table = (name, f, line, how) => add('tables', name, f.path, line, { how });
  each(live.filter((f) => f.path.endsWith('.prisma')), /^model\s+(\w+)\s*\{/gm, (m, f, l) => table(m[1], f, l, 'Prisma'));
  each(live.filter((f) => f.js), /\b(?:pg|mysql|sqlite|singlestore)Table\(\s*['"`]([^'"`]+)['"`]/g, (m, f, l) => table(m[1], f, l, 'Drizzle'));
  each(live.filter((f) => f.js), /@Entity\([^)]*\)[\s\S]{0,300}?\bclass\s+(\w+)/g, (m, f, l) => table(m[1], f, l, 'TypeORM'));
  each(live.filter((f) => f.js), /^@Table\b[\s\S]*?^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+(\w+)/gm, (m, f, l) => { table(m[1], f, l, 'class marked @Table'); });
  each(live.filter((f) => f.js), /\b(?:mongoose\.)?model(?:<[^>]*>)?\(\s*['"](\w+)['"]\s*,/g, (m, f, l) => { if (f.uses.has('mongoose')) table(m[1], f, l, 'Mongoose'); });
  each(live.filter((f) => /\.(java|kt)$/.test(f.path)), /@(?:Entity|Document)\b[\s\S]{0,400}?\bclass\s+(\w+)/g, (m, f, l) => table(m[1], f, l, 'Java entity'));
  each(live.filter((f) => /(^|\/)db\/schema\.rb$/.test(f.path)), /create_table\s+"(\w+)"/g, (m, f, l) => table(m[1], f, l, 'Rails'));
  for (const f of live.filter((x) => x.js && x.uses.has('kysely'))) {
    // new Kysely<Database>: each entry of that type is a table.
    const type = f.code.match(/\bKysely<\s*(\w+)\s*>/)?.[1];
    if (type) each([f], new RegExp(`\\b(?:interface\\s+${type}\\s*|type\\s+${type}\\s*=\\s*)\\{([^{}]*)\\}`, 'g'), (m) => { for (const x of m[1].matchAll(/^\s*['"]?([\w.]+)['"]?\s*:/gm)) table(x[1], f, lineOf(f.code, m.index + m[0].indexOf('{') + 1 + x.index + x[0].search(/\S/)), 'Kysely'); });
  }
  each(live.filter((f) => f.js && /\bTables:\s*\{/.test(f.code)), /^\s*(\w+): \{\s*\n?\s*Row: \{/gm, (m, f, l) => table(m[1], f, l + (m[0].match(/^\s*/)[0].match(/\n/g)?.length ?? 0), 'Supabase'));
  // Python: a class is a table when its line of parents ends at a database model, and it is not abstract.
  const classes = new Map();
  for (const f of live.filter((x) => x.python && !/(^|\/)migrations\//.test(x.path))) {
    const marks = [...f.code.matchAll(/^([ \t]*)class\s+(\w+)[ \t]*(?:\(([^)]*)\))?[ \t]*:/gm)];
    for (const m of marks) {
      // The lines that belong to this class, read one by one: a single pattern over the whole text took minutes on Saleor.
      const inside = new RegExp(`^${m[1]}[ \\t]+\\S|^\\s*$`);
      const lines = f.code.slice(m.index + m[0].length).split('\n', 3000).slice(1);
      const end = lines.findIndex((l) => !inside.test(l) && !/^\s*[)\]}]/.test(l));
      const body = end < 0 ? lines : lines.slice(0, end);
      const meta = body.findIndex((l) => /^\s+class\s+Meta\b/.test(l));
      const inMeta = meta < 0 ? [] : body.slice(meta + 1);
      const item = {
        name: m[2],
        parents: (m[3] ?? '').split(',').map((x) => x.trim().replace(/\[.*$/, '')).filter((x) => x && !x.includes('=')),
        abstract: inMeta.some((l) => /^\s+abstract\s*=\s*True/.test(l)) || body.some((l) => /^\s+__abstract__\s*(:[^=]*)?=\s*True/.test(l)),
        named: body.some((l) => /^\s+__tablename__\s*(:[^=]*)?=/.test(l)),
        f,
        line: lineOf(f.code, m.index),
      };
      if (item.name !== 'Meta') classes.set(item.name, [...(classes.get(item.name) ?? []), item]);
    }
  }
  // A parent is looked for in this file and in what it imports. A class with the same name somewhere else does not count.
  const byPath = new Map(map.files.map((f) => [f.path, new Set((f.imports ?? []).map((i) => i.resolved).filter(Boolean))]));
  const known = new Map();
  const isModel = (c) => {
    if (known.has(c)) return known.get(c);
    known.set(c, false); // a circle ends here
    const is = c.named || c.parents.some((p) => {
      if (/^(models|db)\.Model$/.test(p) || (p === 'Model' && [...c.f.uses].some((u) => /django|peewee/.test(u)))) return true;
      const list = (classes.get(p.split('.').pop()) ?? []).filter((x) => x !== c);
      const near = [...(byPath.get(c.f.path) ?? [])];
      return list.some((x) => (x.f === c.f || near.some((n) => n === x.f.path || (n.endsWith('/__init__.py') && x.f.path.startsWith(n.slice(0, -11))))) && isModel(x));
    });
    known.set(c, is);
    return is;
  };
  for (const list of classes.values()) for (const c of list) if (!c.abstract && isModel(c)) table(c.name, c.f, c.line, 'Python model');
  each(live.filter((f) => f.python && !/(^|\/)migrations\//.test(f.path) && [...f.uses].some((u) => /sqlalchemy/i.test(u))), /^\w+\s*(?::[^=\n]*)?=\s*(?:\w+\.)?Table\(\s*['"](\w+)['"]/gm, (m, f, l) => table(m[1], f, l, 'SQLAlchemy'));
  // SQL files are a history: play them in order. Beside a schema they would count every table twice.
  if (!found.get('tables').size) {
    const sql = live.filter((f) => f.path.endsWith('.sql')).sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }));
    const now = new Map();
    const NAME = '(?:["`\\[]?\\w+["`\\]]?\\s*\\.\\s*)?["`\\[]?(\\w+)["`\\]]?';
    each(sql, new RegExp(`CREATE\\s+(?:UNLOGGED\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${NAME}|DROP\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?${NAME}|ALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?(?:ONLY\\s+)?${NAME}\\s+RENAME\\s+TO\\s+${NAME}`, 'gi'), (m, f, l) => {
      if (m[1]) now.set(m[1], [f, l]);
      else if (m[2]) now.delete(m[2]);
      else if (now.has(m[3])) { now.delete(m[3]); now.set(m[4], [f, l]); }
    });
    for (const [name, [f, l]] of now) table(name, f, l, 'SQL');
  }

  // A second database beside the first: ClickHouse is known by its ENGINE, Tinybird by its file type.
  const second = new Map();
  each(live.filter((f) => f.path.endsWith('.sql')).sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true })), /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[`"]?\w+[`"]?\.)?[`"]?(\w+)[`"]?([^;]*)|\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:[`"]?\w+[`"]?\.)?[`"]?(\w+)/gi, (m, f, l) => { if (m[3]) second.delete(m[3]); else if (/\bENGINE\s*=?\s*\w*(MergeTree|Log|Memory|Distributed)/i.test(m[2])) second.set(m[1], [f, l]); });
  for (const [name, [f, l]] of second) if (!found.get('tables').has(name)) table(name, f, l, 'ClickHouse');
  for (const f of map.files) if (f.path.endsWith('.datasource')) table(posix.basename(f.path, '.datasource'), f, 1, 'Tinybird');

  // knex migrations are a history too: only what goes forward counts, not the way back.
  if (!found.get('tables').size) {
    const now = new Map();
    const steps = live.filter((f) => f.js && /(^|\/)migrations?\//.test(f.path)).sort((a, b) => posix.basename(a.path).localeCompare(posix.basename(b.path), 'en', { numeric: true }));
    for (const f of steps) {
      const back = f.code.search(/\bfunction\s+down\b|\bdown\s*=|\bexports\.down\b/);
      each([{ ...f, code: back < 0 ? f.code : f.code.slice(0, back) }], /\.(createTable(?:IfNotExists)?|dropTable(?:IfExists)?|renameTable)\(\s*(?:['"`](\w+)['"`]|([\w$.]+))(?:\s*,\s*(?:['"`](\w+)['"`]|([\w$.]+)))?/g, (m, _, l) => {
        const name = (m[2] ?? m[3]).split('.').pop();
        if (m[1].startsWith('create')) now.set(name, [f, l]);
        else now.delete(name);
        if (m[1] === 'renameTable') now.set((m[4] ?? m[5] ?? name).split('.').pop(), [f, l]);
      });
    }
    for (const [name, [f, l]] of now) table(name, f, l, 'knex');
  }

  // ---------- APIs ----------
  const api = (name, f, line, how) => add('apis', name, f.path, line, { how });
  const join = (...p) => `/${p.join('/')}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
  for (const f of live.filter((x) => x.js)) {
    const uses = (re) => [...f.uses].some((u) => re.test(u));
    const each1 = (re, make) => each([f], re, make);
    if (uses(/^(express|fastify|koa-router|@koa\/router|hono|@hono\/.*|find-my-way|polka|restify|elysia|h3)$/)) each1(/(?<![\w$])(?:([\w$]+)\s*|\)\s*)\.(get|post|put|patch|delete|all)\(\s*\[?\s*(['"`])([^'"`\n]*)\3\s*[,\]]/g, (m, _, l) => { if ((/^[/*]/.test(m[4]) || /^(router|app|server|route)$/i.test(m[1] ?? '')) && !/^(map|cache|headers|params|axios|client|request|agent|http|fetcher|api[A-Z]\w*)$/i.test(m[1] ?? '')) api(`${m[2].toUpperCase()} ${m[4]}`, f, l, 'server route'); });
    if (uses(/^(express|fastify|koa-router|@koa\/router|hono|polka|restify)$/)) each1(/(?<![\w$.])(?:router|app|server)\.(get|post|put|patch|delete|all)\(\s*([A-Za-z_$][\w$.]*|`[^`\n]*\$\{[^\n]*?`)\s*,/g, (m, _, l) => { if (!m[2].startsWith('`')) api(`${m[1].toUpperCase()} (address made in code: ${m[2]})`, f, l, 'server route'); });
    const route = f.path.match(/(?:^|\/)app\/(.*\/)?route\.[jt]sx?$/);
    if (route) each1(/\bexport\s+(?:async\s+)?(?:function|const|let|var)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b|\bexport\s*(?:const\s*)?\{([^}]*)\}/g, (m, _, l) => { for (const v of m[1] ? [m[1]] : m[2].match(/\b(GET|POST|PUT|PATCH|DELETE)\b/g) ?? []) api(`${v} ${join((route[1] ?? '').replace(/\([^/]*\)\//g, ''))}`, f, l, 'Next.js'); });
    const page = f.path.match(/(?:^|\/)pages\/(api\/.*?)(?:\/index)?\.[jt]sx?$/);
    if (page && /\bexport\s+default\b/.test(f.code)) api(`ANY ${join(page[1])}`, f, 1, 'Next.js');
    // tRPC: the name is the key in router({ ... }), or the constant, whatever the procedure itself is called.
    if (/trpc/i.test([...f.uses].join(' ') + f.path) || /\bprocedure\b|Procedure\b|[rR]outer\(\s*\{/.test(f.code)) {
      const flat = f.code.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\[\s\S])*`/g, (x) => x[0] + x.slice(1, -1).replace(/[^\n]/g, '_') + x[0]);
      each1(/\.(query|mutation|subscription)\(/g, (m, _, l) => {
        let depth = 0;
        let start = null; // where this entry begins
        for (let k = m.index - 1; k >= 0 && m.index - k < 60_000; k -= 1) {
          const c = flat[k];
          if (')]}'.includes(c)) depth += 1;
          else if ('([{'.includes(c)) {
            if (depth) { depth -= 1; continue; }
            if (c !== '{' || !/[rR]outer\(\s*$/.test(flat.slice(Math.max(0, k - 40), k))) return;
            const key = flat.slice(start ?? k + 1, m.index).match(/^\s*(?:['"]?)([\w$]+)['"]?\s*:/)?.[1];
            if (key) api(`${m[1]} ${key}`, f, l, 'tRPC');
            return;
          } else if (!depth && c === ',' && start === null) start = k + 1;
          else if (!depth && c === '=' && flat[k + 1] !== '>' && !/[=!<>]/.test(flat[k - 1])) {
            const name = flat.slice(Math.max(0, k - 200), k).match(/\bconst\s+([\w$]+)[^=;]*$/)?.[1];
            if (name && /[pP]rocedure\b|authed\w*/.test(flat.slice(k, m.index))) api(`${m[1]} ${name}`, f, l, 'tRPC');
            return;
          }
        }
      });
    }
    // @Controller('x') with @Get('y'): NestJS and others that write it the same way.
    if (uses(/^(@nestjs\/common|@overnightjs\/core|routing-controllers|tsoa|@tsoa\/runtime|@tsed\/.*|inversify-express-utils)$/)) {
      const bases = [...f.code.matchAll(/@(?:Controller|JsonController|Route)\(\s*(?:\{[^}]*?\bpath\s*:\s*)?(?:['"`]([^'"`]*)['"`])?/g)];
      each1(/@(Get|Post|Put|Patch|Delete|All)\(\s*(\[[^\]]*\]|['"`][^'"`]*['"`])?[^)\n]*\)/g, (m, _, l) => {
        const base = bases.filter((b) => b.index < m.index).pop()?.[1] ?? '';
        for (const at of m[2]?.match(/(?<=['"`])[^'"`,\]]+(?=['"`])/g) ?? ['']) api(`${m[1].toUpperCase()} ${join(base, at)}`, f, l, 'controller');
      });
    }
    // fastify.route({ method: 'GET', url: '/x' })
    if (uses(/fastify/) || /\b[Ff]astify/.test(f.code)) each1(/(?<![\w$])[\w$]+\.route\(\s*\{/g, (m, _, l) => {
      const inside = f.code.slice(m.index, m.index + 1500);
      const url = inside.match(/\b(?:url|path)\s*:\s*(?:['"`]([^'"`]*)['"`]|([\w$.]+))/);
      const method = inside.match(/\bmethod\s*:\s*(\[[^\]]*\]|['"`]\w+['"`])/);
      if (url && method) for (const v of method[1].match(/\w+/g)) api(`${v.toUpperCase()} ${url[1] === undefined ? `(address made in code: ${url[2]})` : join(url[1])}`, f, l, 'server route');
    });
  }
  each(live.filter((f) => /\.(graphqls?|gql)$/.test(f.path)), /^(?:extend\s+)?type\s+(Query|Mutation|Subscription)\b[^{]*\{([\s\S]*?)^\}/gm, (m, f) => {
    const at = m.index + m[0].indexOf('{') + 1;
    const body = m[2].replace(/"""[\s\S]*?"""|"[^"\n]*"|#[^\n]*/g, (x) => x.replace(/[^\n]/g, ' '));
    // Only what is outside every bracket is an API; inside are its inputs.
    let depth = 0;
    const open = body.replace(/[^\n]/g, (c) => {
      if (c === '(') depth += 1;
      const keep = depth === 0;
      if (c === ')') depth -= 1;
      return keep ? c : ' ';
    });
    for (const x of open.matchAll(/^\s*(\w+)\s*:/gm)) api(`${m[1].toLowerCase()} ${x[1]}`, f, lineOf(f.code, at + x.index + x[0].indexOf(x[1])), 'GraphQL');
  });
  // GraphQL written in code: @Mutation(() => Team, {...}) createTeam(). Beside a schema file it would count twice.
  if (![...found.get('apis').values()].some((x) => x.how === 'GraphQL')) for (const f of live.filter((x) => x.js && [...x.uses].some((u) => /^(@nestjs\/graphql|type-graphql)$/.test(u)))) {
    each([f], /@(Query|Mutation|Subscription)\(/g, (m, _, l) => {
      const past = (from) => { let depth = 0; for (let k = from; k < f.code.length; k += 1) { if (f.code[k] === '(') depth += 1; else if (f.code[k] === ')') { depth -= 1; if (!depth) return k + 1; } } return f.code.length; };
      let at = past(m.index + m[0].length - 1);
      const given = f.code.slice(m.index, at).match(/\bname\s*:\s*['"](\w+)['"]/)?.[1];
      for (let more; (more = f.code.slice(at).match(/^\s*@\w+\(/)); ) at = past(at + more[0].length - 1);
      const name = given ?? f.code.slice(at).match(/^\s*(?:(?:public|private|protected|async)\s+)*(\w+)\s*[(<]/)?.[1];
      if (name) api(`${m[1].toLowerCase()} ${name}`, f, l, 'GraphQL in code');
    });
  }
  const py = live.filter((f) => f.python);
  each(py.filter((f) => /urls?(\/|\.py$)|\/urls\//.test(f.path) || f.uses.has('django')), /(?<![\w.])(?:re_path|path|url)\(\s*r?(['"])([^'"\n]*)\1\s*,(?!\s*include\b)/g, (m, f, l) => { if (/urlpatterns/.test(f.code)) api(`ANY /${m[2]}`, f, l, 'Django'); });
  each(py, /^[ \t]*@[\w.]+\.(route|get|post|put|patch|delete|websocket)\(\s*r?['"]([^'"]*)['"]/gm, (m, f, l) => api(`${m[1] === 'route' ? 'ANY' : m[1].toUpperCase()} ${join(m[2])}`, f, l, 'Python route'));
  each(py, /\b(?:add_url_rule|register_view)\(([\s\S]{0,300}?)\)\s*$/gm, (m, f, l) => { for (const r of m[1].matchAll(/['"](\/[^'"]*)['"]/g)) api(`ANY ${r[1]}`, f, l, 'Flask'); });
  for (const f of live.filter((x) => /\.(java|kt)$/.test(x.path))) {
    const place = (inside) => inside?.match(/(?:^|\bpath\s*=|\bvalue\s*=)\s*[{[]?\s*"([^"]*)"/)?.[1] ?? '';
    const base = place(f.code.match(/@RequestMapping\(([^)]*)\)[\s\S]{0,300}?\bclass\b/)?.[1]);
    each([f], /@RequestMapping\(([^)]*)\)(?!\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:public\s+|final\s+|abstract\s+|open\s+)*(?:class|interface)\b)/g, (m, _, l) => api(`${m[1].match(/\b(GET|POST|PUT|PATCH|DELETE)\b/)?.[1] ?? 'ANY'} ${join(base, place(m[1]))}`, f, l, 'Spring'));
    each([f], /@(Get|Post|Put|Patch|Delete)Mapping\b(?:\(([^)]*)\))?/g, (m, _, l) => api(`${m[1].toUpperCase()} ${join(base, place(m[2]))}`, f, l, 'Spring'));
  }
  // ---------- the project's own code, known by the names it gives ----------
  each(code, /\b(createServer|Bun\.serve|Deno\.serve|new\s+(?:WebSocketServer|WebSocket\.Server))\s*\(/g, (m, f, l) => add('server', m[1].replace(/\s+/g, ' '), f.path, l));
  const OWN = {
    login: /password|passcode|passkey|unlock|signin|sign_in|login|logout|sessiontoken|createsession|authenticat/i,
    payments: /[Pp]ayment|[Cc]heckout|[Ii]nvoice|[Rr]efund|[Bb]illing|[Pp]ay_?[Ll]ink|(^p|P)ay(?=[A-Z]|$)/,
    checking: /^(validate|assert|sanitize|verify)[A-Z_]/,
  };
  for (const f of code) {
    const said = [...f.code.matchAll(/\b(?:function\s*\*?|class|def|func|fn|fun|const|let)\s+([A-Za-z_$][\w$]*)/g)];
    for (const [id, words] of Object.entries(OWN)) {
      // Signing a transaction or a message is not signing in.
      const hits = said.filter((m) => words.test(m[1]) && !(id === 'login' && /(^sign|Sign|_sign)(?!_?(in|out|up)(?![a-z]))/i.test(m[1].replace(/assign|design/gi, ''))));
      if (!hits.length) continue;
      const all = [...new Set(hits.map((m) => m[1]))];
      add(id, f.path, f.path, lineOf(f.code, hits[0].index), { own: true, how: `own code: ${all.slice(0, 3).join(', ')}${all.length > 3 ? ` and ${all.length - 3} more` : ''}` });
    }
  }
  for (const [name, i] of found.get('server')) if (!i.how && !TEST.test(i.file)) sign('apis', `the code uses ${name} (${i.file})`);

  // A server made by hand compares the address itself: if (url.pathname === '/jobs').
  each(live.filter((f) => f.js && /\b(createServer|Bun\.serve|Deno\.serve)\s*\(/.test(f.code)), /\b(?:pathname|url|path)\s*===?\s*['"](\/[^'"]*)['"]|\bcase\s*['"](\/[^'"]*)['"]\s*:/g, (m, f, l) => api(`ANY ${m[1] ?? m[2]}`, f, l, 'hand-made server'));

  // ---------- outside addresses, settings, stored data, permissions ----------
  each(code, /\b(?:https?|wss?):\/\/([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,})(?=[/:'"`?#\s)$]|$)/g, (m, f, l) => { if (!NOT_A_PLACE.test(m[1])) add('addresses', m[1].toLowerCase(), f.path, l, ONLY_A_LINK.test(m[1]) ? { how: 'probably only a link' } : {}); });
  each(code, /\bprocess\.env(?:\.([A-Za-z_]\w*)|\[\s*['"](\w+)['"]\s*\])|\bimport\.meta\.env\.([A-Za-z_]\w*)|\bos\.(?:environ(?:\.get)?|getenv)\s*[[(]\s*['"](\w+)['"]|\bDeno\.env\.get\(\s*['"](\w+)['"]|\bSystem\.getenv\(\s*"(\w+)"/g, (m, f, l) => add('settings', m.slice(1).find(Boolean), f.path, l));
  each(code.filter((f) => !f.python), /\b(localStorage|sessionStorage|indexedDB|document\.cookie|(?:chrome|browser)\.storage\.(?:local|sync|session|managed)|AsyncStorage|SecureStore|caches\.open|CacheStorage|MMKV|UserDefaults|SharedPreferences|Keychain)\b/g, (m, f, l) => add('stored_on_device', m[1], f.path, l));
  each(code.filter((f) => f.js), /\b(crypto\.subtle|crypto\.getRandomValues)\b/g, (m, f, l) => add('security', m[1], f.path, l));
  each(code.filter((f) => f.js), /\bnew\s+(WebSocket|EventSource|WebTransport|BroadcastChannel|SharedWorker|Worker)\s*\(/g, (m, f, l) => add(/Worker/.test(m[1]) ? 'jobs' : 'live', m[1], f.path, l));
  each(code.filter((f) => f.js), /(?<![\w$.])chrome\.(runtime\.\w+|\w+)|\bnavigator\.(geolocation|mediaDevices|usb|hid|bluetooth|serial|clipboard|credentials|serviceWorker|share|wakeLock|locks)\b/g, (m, f, l) => { if (m[1] !== 'storage') add('powers', m[1] ? `chrome.${m[1]}` : `navigator.${m[2]}`, f.path, l); });
  each(code.filter((f) => f.js && f.uses.has('webextension-polyfill')), /(?<![\w$.])browser\.(runtime\.\w+|\w+)/g, (m, f, l) => { if (m[1] !== 'storage') add('powers', `browser.${m[1]}`, f.path, l); });
  each(code.filter((f) => f.js), /(?<![\w/-])["']?(host_permissions|optional_host_permissions|optional_permissions|permissions)["']?\s*:\s*\[([^\]]*)\]/g, (m, f, l) => { if (/(^|\/)(manifest(\.config)?|wxt\.config|vite\.config|crx\.config)\.[cm]?[jt]s$/.test(f.path)) for (const x of m[2].matchAll(/['"]([^'"]+)['"]/g)) add('permissions', x[1], f.path, l); });
  for (const f of live.filter((x) => /manifest[^/]*\.json$/.test(x.path) && x.code.includes('manifest_version'))) {
    try {
      const m = JSON.parse(f.code);
      for (const k of ['permissions', 'host_permissions', 'optional_permissions', 'optional_host_permissions']) for (const x of m[k] ?? []) if (typeof x === 'string') add('permissions', x, f.path, lineOf(f.code, Math.max(0, f.code.indexOf(JSON.stringify(x)))));
    } catch { sign('permissions', `${f.path} is not valid JSON`); }
  }
  each(live.filter((f) => /AndroidManifest\.xml$/.test(f.path)), /<uses-permission[^>]*android:name="([^"]+)"/g, (m, f, l) => add('permissions', m[1], f.path, l));
  each(live.filter((f) => /Info\.plist$/.test(f.path)), /<key>(NS\w+UsageDescription)<\/key>/g, (m, f, l) => add('permissions', m[1], f.path, l));
  each(live.filter((f) => f.path.endsWith('.rs')), /#\[(program|account)\][\s\S]{0,200}?\b(?:mod|struct)\s+(\w+)/g, (m, f, l) => add('blockchain', `on-chain ${m[1]} ${m[2]}`, f.path, l));
  each(live.filter((f) => f.path.endsWith('.sol')), /^\s*(?:abstract\s+)?contract\s+(\w+)/gm, (m, f, l) => add('blockchain', `contract ${m[1]}`, f.path, l));

  // ---------- who may do what: the names that check it, in any language ----------
  const role = (name, f, l) => add('roles', name, f.path, l);
  each(code, /(?<![\w$])((?:is|has|can|require|check|ensure|assert|verify|must|only)_?(?:[A-Z_]?\w*?)(?:[Aa]dmin|[Mm]oderator|[Ss]uper_?[Uu]ser|[Oo]wner|[Rr]oles?|[Pp]ermissions?|[Pp]rivileges?)(?:\w*)\??)(?![\w$])/g, (m, f, l) => role(f.path.endsWith('.rb') ? m[1] : m[1].replace(/\?$/, ''), f, l));
  each(code, /(?<![\w$.])(can\?|authorize!?|Gate::\w+|adminProcedure|protectedProcedure|defineAbility\w*|createMongoAbility)(?=[\s(])/g, (m, f, l) => role(m[1], f, l));
  each(code, /@(Roles|Authenticated|PreAuthorize|Secured|UseGuards|permission_required|login_required|RequirePermissions?)\b/g, (m, f, l) => role(`@${m[1]}`, f, l));
  each(live, /\b(?:enum|class|type|model)\s+(\w*(?:Role|Permission)s?)\b/g, (m, f, l) => role(`${m[1]} (the list of them)`, f, l));
  each(code, /\bclass\s+(\w+Policy)\b/g, (m, f, l) => role(m[1], f, l));

  // ---------- hosting, tests, commands ----------
  for (const f of map.files) if ((HOSTING.test(f.path) || /^(\.husky|\.githooks)\/[a-z-]+$|^lefthook\.ya?ml$/.test(f.path))) add('hosting', f.path, f.path, 1);
  const tests = map.files.filter((f) => TEST.test(f.path) && /\.([cm]?[jt]sx?|py|java|kt|go|rb|swift)$/.test(f.path) && !/\.(stories|story|mock)\./.test(f.path) && !/(^|\/)(stories|__mocks__|\.storybook)\//.test(f.path));
  if (tests.length) add('testing', `${tests.length} test files`, tests[0].path, 1);
  for (const f of live.filter((x) => posix.basename(x.path) === 'package.json')) {
    try {
      const json = JSON.parse(f.code);
      const where = posix.dirname(f.path);
      for (const k of Object.keys(json.scripts ?? {})) add('commands', `${where === '.' ? '' : `${where}: `}${k}`, f.path, lineOf(f.code, Math.max(0, f.code.indexOf(`"${k}"`, f.code.indexOf('"scripts"')))));
      for (const k of typeof json.bin === 'object' ? Object.keys(json.bin ?? {}) : []) add('commands', `command ${k}`, f.path, lineOf(f.code, Math.max(0, f.code.indexOf(`"${k}"`))));
    } catch { /* the map already reports a package.json that is not valid */ }
  }

  // A language this script has no rules for: an empty list says nothing about it.
  const all = map.files.filter((f) => codeLanguage(f.path) && !TEST.test(f.path));
  const unread = [];
  for (const language of new Set(all.map((f) => codeLanguage(f.path)))) {
    if (RULES_FOR.has(language)) continue;
    const n = all.filter((f) => codeLanguage(f.path) === language).length;
    if (n >= 5 && !/^(sql|shell|bash|css|html)$/.test(language)) unread.push(`${n} ${language} files`);
    if (n >= 20 && n >= all.length * 0.1) for (const [id] of SECTIONS) if (id !== 'hosting' && id !== 'commands') sign(id, `${n} ${language} files, a language it has no rules for`);
  }

  const added = checked ? addChecked(project, live, found, add) : [];
  const looked = checked ? addSeen(project, found, add) : null;

  const sections = SECTIONS.map(([id, title]) => {
    const items = [...found.get(id).values()].sort((a, b) => (id === 'addresses' ? (a.how ? 1 : 0) - (b.how ? 1 : 0) : (a.own ? 1 : 0) - (b.own ? 1 : 0)) || b.places - a.places || a.name.localeCompare(b.name));
    const why = items.length ? null : signs.get(id) ?? null;
    // Tables and APIs may also be in a language it has no rules for: then the list is not complete, and it says so.
    const partly = items.length && unread.length && /^(tables|apis)$/.test(id) ? `not complete: ${unread.join(', ')} have no rules yet` : null;
    // An AI reads for what code does, not for names. Until it has looked, "not found" is only what the fixed rules say.
    const unconfirmed = checked && !items.length && !why && BY_AI.includes(id) && !looked.has(id);
    return { id, title, status: items.length ? 'found' : why ? 'could not read' : 'not found', why, partly, items, ...(unconfirmed ? { unconfirmed: true } : {}) };
  });
  const unexplained = [...strange.values(), ...endings.values()].sort((a, b) => (a.what === b.what ? b.files - a.files || a.name.localeCompare(b.name) : a.what === 'package' ? -1 : 1));
  return { sections, unexplained, added };
}

// The kinds of thing an AI can see in code that writes its own, without a known package.
export const BY_AI = ['tables', 'apis', 'server', 'cache', 'jobs', 'live', 'login', 'security', 'roles', 'payments', 'blockchain', 'ai', 'messages', 'files_storage', 'documents', 'measuring', 'watching', 'stored_on_device', 'checking'];

const seen = (project, name) => { try { return JSON.parse(fs.readFileSync(path.join(folderOf(project), name), 'utf8')); } catch { return null; } };

// What the AI check and the readers saw, each with its line. A line that does not hold the quote is not taken.
function addSeen(project, found, add) {
  const check = seen(project, 'work/inventory-check.json');
  const cache = new Map();
  const guard = loadGuard(project);
  for (const item of [...(check?.items ?? []), ...Object.values(seen(project, 'notes.json') ?? {}).flat()]) {
    if (!BY_AI.includes(item?.section) || !String(item.name ?? '').trim() || String(item.quote ?? '').trim().length < 3) continue;
    if (checkCode(project, { label: item.name, evidence: item }, cache, guard)) continue;
    const list = found.get(item.section);
    const file = posix.normalize(item.file);
    if ([...list.values()].some((x) => x.file === file && Math.abs(x.line - item.line) <= 2)) continue;
    add(item.section, String(item.name).replace(/\s+/g, ' ').slice(0, 80), file, item.line, { how: 'seen by the AI' });
  }
  return new Set(check?.looked ?? []);
}

// The AI check names each way of writing that the fixed rules miss, with a pattern for it. The script runs the pattern, so
// that every one is listed by name, file and line, and the AI's own count is never taken for the list.
function addChecked(project, files, found, add) {
  let ways;
  try { ways = JSON.parse(fs.readFileSync(path.join(folderOf(project), 'work', 'inventory-check.json'), 'utf8')).ways ?? []; } catch { return []; }
  const added = [];
  for (const [i, w] of ways.entries()) {
    if (w.complete || !/^(apis|tables)$/.test(w.section) || !w.pattern) continue;
    let pattern;
    let where;
    try { pattern = new RegExp(w.pattern, 'g'); where = new RegExp(w.files || '.'); } catch { continue; }
    const list = found.get(w.section);
    const taken = new Set([...list.values()].map((x) => `${x.file}:${x.line}`));
    let n = 0;
    for (const f of files.filter((x) => where.test(x.path))) {
      f.code.split('\n').forEach((text, at) => {
        if (text.length > 2000 || taken.has(`${f.path}:${at + 1}`)) return;
        for (const m of text.matchAll(pattern)) if (m[1]) { add(w.section, m[1], f.path, at + 1, { how: `found by the AI check: ${w.how}` }); n += 1; }
      });
    }
    added[i] = n;
  }
  return added;
}
