CREATE TABLE IF NOT EXISTS usuarios (
  id uuid PRIMARY KEY,
  correo text NOT NULL,
  usuario text NOT NULL,
  clave text NOT NULL,
  es_admin boolean NOT NULL DEFAULT false,
  creado timestamptz NOT NULL DEFAULT now()
);
-- Las cuentas anteriores a esta columna tienen todas foto.
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS foto boolean NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS usuarios_correo ON usuarios (lower(correo));
CREATE UNIQUE INDEX IF NOT EXISTS usuarios_usuario ON usuarios (lower(usuario));

-- Solo se guarda el hash del identificador: con la base de datos no se puede suplantar a nadie.
CREATE TABLE IF NOT EXISTS sesiones (
  hash text PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  caduca timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS videos (
  id uuid PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  nombre text NOT NULL,
  formato text NOT NULL CHECK (formato IN ('mp4', 'mkv')),
  bytes bigint NOT NULL,
  miniatura boolean NOT NULL DEFAULT false,
  creado timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE videos ADD COLUMN IF NOT EXISTS previa boolean NOT NULL DEFAULT false;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS previa_intentos smallint NOT NULL DEFAULT 0;
-- El archivo no está en el disco. Se comprueba en cada arranque.
ALTER TABLE videos ADD COLUMN IF NOT EXISTS falta boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS videos_creado ON videos (creado DESC, id);
CREATE INDEX IF NOT EXISTS videos_usuario ON videos (usuario_id);

CREATE TABLE IF NOT EXISTS denuncias (
  video_id uuid NOT NULL REFERENCES videos ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  motivo text NOT NULL,
  creado timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (video_id, usuario_id)
);
