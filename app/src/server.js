const path = require('path');
const os = require('os');
const express = require('express');
const { Pool } = require('pg');

const REQUISES = [
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD',
  'APP_PORT',
];

for (const nom of REQUISES) {
  if (!process.env[nom]) {
    console.error(`variable d'environnement manquante : ${nom}`);
    process.exit(1);
  }
}

const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  connectionTimeoutMillis: 2000,
});

pool.on('error', (err) => {
  console.error('erreur postgres :', err.message);
});

const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

const wrap = (fn) => {
  return (req, res) => {
    fn(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'erreur interne' });
    });
  };
};

app.get('/healthz', (req, res) => {
  res.status(200).send('ok');
});

app.get('/readyz', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).send('ready');
  } catch {
    res.status(503).send('database unavailable');
  }
});

app.get('/api/info', (req, res) => {
  res.json({ pod: os.hostname() });
});

app.get('/api/tasks', wrap(async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, titre, terminee, date_creation FROM taches ORDER BY id'
  );

  res.json(rows);
}));

app.post('/api/tasks', wrap(async (req, res) => {
  const titre = (req.body.titre || '').trim();

  if (!titre) {
    return res.status(400).json({ error: 'titre obligatoire' });
  }

  const { rows } = await pool.query(
    'INSERT INTO taches (titre) VALUES ($1) RETURNING *',
    [titre]
  );

  res.status(201).json(rows[0]);
}));

app.put('/api/tasks/:id', wrap(async (req, res) => {
  const { titre = null, terminee = null } = req.body;

  const { rows } = await pool.query(
    `UPDATE taches
     SET titre = COALESCE($1, titre),
         terminee = COALESCE($2, terminee)
     WHERE id = $3
     RETURNING *`,
    [titre, terminee, req.params.id]
  );

  if (rows.length === 0) {
    return res.status(404).json({ error: 'introuvable' });
  }

  res.json(rows[0]);
}));

app.delete('/api/tasks/:id', wrap(async (req, res) => {
  const { rowCount } = await pool.query(
    'DELETE FROM taches WHERE id = $1',
    [req.params.id]
  );

  res.status(rowCount ? 204 : 404).end();
}));

const server = app.listen(Number(process.env.APP_PORT), '0.0.0.0', () => {
  console.log(`taskboard ecoute sur le port ${process.env.APP_PORT}`);
});

process.on('SIGTERM', () => {
  server.close(() => {
    pool.end().then(() => {
      process.exit(0);
    });
  });
});
