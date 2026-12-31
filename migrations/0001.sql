create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);

create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);

create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

create table "passkey" ("id" text not null primary key, "name" text, "publicKey" text not null, "userId" text not null references "user" ("id") on delete cascade, "credentialID" text not null, "counter" integer not null, "deviceType" text not null, "backedUp" integer not null, "transports" text, "createdAt" date, "aaguid" text);

create index "session_userId_idx" on "session" ("userId");

create index "account_userId_idx" on "account" ("userId");

create index "verification_identifier_idx" on "verification" ("identifier");

create index "passkey_userId_idx" on "passkey" ("userId");

create index "passkey_credentialID_idx" on "passkey" ("credentialID");

CREATE TABLE ck_invite (
 email TEXT PRIMARY KEY COLLATE NOCASE, role INTEGER NOT NULL CHECK(role IN(10,20,30,40,50)),
 expires INTEGER NOT NULL, issuer TEXT, claimed TEXT, nonce TEXT NOT NULL UNIQUE
);

CREATE TRIGGER ck_accept AFTER INSERT ON user BEGIN
 SELECT CASE WHEN NEW.emailVerified<>1 OR NOT EXISTS (
   SELECT 1 FROM ck_invite WHERE email=NEW.email AND expires>unixepoch() AND claimed IS NULL
 ) THEN RAISE(ABORT,'No active invitation') END;
 INSERT INTO users(id,email,name,email_verified,role,data)
 SELECT NEW.id,lower(NEW.email),NEW.name,1,role,'{"welcomeDismissed":true}' FROM ck_invite WHERE email=NEW.email;
 UPDATE ck_invite SET claimed=NEW.id WHERE email=NEW.email;
END;

CREATE TRIGGER ck_sync AFTER UPDATE OF email,name,image ON user BEGIN
 UPDATE users SET email=lower(NEW.email),name=NEW.name,avatar_url=NEW.image WHERE id=NEW.id;
END;

CREATE TRIGGER ck_last BEFORE UPDATE OF role,disabled ON users
WHEN OLD.disabled=0 AND OLD.role=50 AND (NEW.disabled=1 OR NEW.role<50)
AND NOT EXISTS (SELECT 1 FROM users WHERE id!=OLD.id AND disabled=0 AND role=50)
BEGIN SELECT RAISE(ABORT,'Last administrator'); END;

CREATE TABLE ck_pref (
 id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
 lang TEXT CHECK(lang IN('zh','en')), theme TEXT CHECK(theme IN('light','dark','system'))
);

CREATE TABLE ck_saved (
 user_id TEXT REFERENCES user(id) ON DELETE CASCADE, article TEXT NOT NULL,
 created INTEGER DEFAULT(unixepoch()), PRIMARY KEY(user_id,article)
);

CREATE TABLE ck_review (
 entry TEXT PRIMARY KEY, owner TEXT NOT NULL, version INTEGER, revision TEXT,
 title TEXT, content TEXT, submitted INTEGER DEFAULT(unixepoch())
);

CREATE TRIGGER ck_review_publish BEFORE UPDATE ON ec_posts
WHEN NEW.status IN ('published','scheduled') AND (OLD.status NOT IN ('published','scheduled') OR NEW.live_revision_id IS NOT OLD.live_revision_id)
AND EXISTS (SELECT 1 FROM users WHERE id=OLD.author_id AND role=20)
AND NOT EXISTS (SELECT 1 FROM ck_review WHERE entry=OLD.id AND owner=OLD.author_id
 AND version=OLD.version AND revision IS OLD.draft_revision_id AND title IS OLD.title AND content IS OLD.content)
BEGIN SELECT RAISE(ABORT,'Resubmit the current version'); END;

CREATE TRIGGER ck_review_stale AFTER UPDATE ON ec_posts WHEN
 NEW.status='published' OR NEW.deleted_at IS NOT NULL OR NEW.version!=OLD.version OR NEW.draft_revision_id IS NOT OLD.draft_revision_id OR NEW.title IS NOT OLD.title OR NEW.content IS NOT OLD.content
BEGIN DELETE FROM ck_review WHERE entry=NEW.id; END;

CREATE TABLE ck_translation (
 entry TEXT PRIMARY KEY REFERENCES ec_posts(id) ON DELETE CASCADE, revision TEXT NOT NULL,
 locale TEXT NOT NULL, result TEXT, retry INTEGER NOT NULL DEFAULT 0, attempts INTEGER DEFAULT 0
);

CREATE TRIGGER ck_translation_stale AFTER UPDATE ON ec_posts WHEN
 NEW.status!='published' OR NEW.deleted_at IS NOT NULL OR NEW.live_revision_id IS NOT OLD.live_revision_id OR NEW.version!=OLD.version
BEGIN DELETE FROM ck_translation WHERE entry=NEW.id; END;

CREATE TABLE ck_confirmation (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 session_id TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE, operation TEXT NOT NULL, expires INTEGER NOT NULL
);

CREATE TABLE ck_cleanup (storage_key TEXT PRIMARY KEY);
