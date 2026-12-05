--Exécuté 1 fois, quand le répertoire est vide
CREATE TABLE IF NOT EXISTS taches (
  id            SERIAL PRIMARY KEY,
  titre         VARCHAR(200) NOT NULL,
  terminee      BOOLEAN      NOT NULL DEFAULT FALSE,
  date_creation TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO taches (titre, terminee) VALUES
  ('Installer minikube', TRUE),
  ('Écrire le Dockerfile', FALSE),
  ('Déployer sur Kubernetes', FALSE);