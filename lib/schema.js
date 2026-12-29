// Tabelas do banco (Cloudflare D1). O site cria sozinho o que faltar no primeiro acesso; nada é apagado.
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'aluno' CHECK (role IN ('admin','professor','aluno')),
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('ativo','pendente','bloqueado')),
  seen_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS login_fails (
  email TEXT NOT NULL,
  at INTEGER NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS login_fails_email ON login_fails(email, at)`,
  `CREATE TABLE IF NOT EXISTS lessons (
  id TEXT PRIMARY KEY,
  module INTEGER NOT NULL,
  title TEXT NOT NULL,
  src TEXT NOT NULL,
  vid TEXT NOT NULL,
  full TEXT NOT NULL DEFAULT '',
  minutes INTEGER,
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','publicado')),
  pdf_id TEXT NOT NULL DEFAULT '',
  pdf_name TEXT NOT NULL DEFAULT '',
  author_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT ''
)`,
  `CREATE TABLE IF NOT EXISTS progress (
  user_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('andamento','visto')),
  at TEXT NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
)`,
  `CREATE TABLE IF NOT EXISTS lives (
  id TEXT PRIMARY KEY,
  module INTEGER NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  text TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  answered_at TEXT NOT NULL DEFAULT ''
)`,
  `CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  text TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT '',
  wall INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  wa TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  study TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  consent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS leads_wa ON leads(wa)`,
  `CREATE TABLE IF NOT EXISTS bot_state (
  wa TEXT PRIMARY KEY,
  step INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  public INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
)`,
  `INSERT OR IGNORE INTO settings (key, value) VALUES
  ('whatsapp', '5588996341305'),
  ('waMsg', 'Oi, Sammy! Vim pelo site e quero saber mais sobre o curso LOGOS.'),
  ('heroTitle', ''),
  ('heroText', ''),
  ('instagram', ''), ('tiktok', ''), ('youtube', ''),
  ('maintenance', '0'),
  ('signup', 'pagos'),
  ('group', ''),
  ('pdfId', ''), ('pdfName', '')`,
];

let ready = false;
export async function ensureSchema(db) {
  if (ready) return;
  try {
    await db.prepare('SELECT 1 FROM settings LIMIT 1').first(); // settings é a última tabela criada
  } catch (e) {
    if (!/no such table/i.test(String(e))) throw e;
    await db.batch(SCHEMA.map((s) => db.prepare(s)));
  }
  ready = true;
}
