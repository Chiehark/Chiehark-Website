CREATE TABLE ck_avatar (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  id TEXT NOT NULL UNIQUE,
  png BLOB NOT NULL
);

CREATE TRIGGER ck_avatar_reset AFTER UPDATE OF image ON user BEGIN
  DELETE FROM ck_avatar WHERE user_id=NEW.id AND NEW.image IS NOT ('/api/avatar?id=' || id);
END;
