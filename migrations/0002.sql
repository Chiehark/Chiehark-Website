-- Native comment deletion otherwise cascades into other users' replies.
CREATE TRIGGER ck_keep_replies BEFORE DELETE ON _emdash_comments BEGIN
 UPDATE _emdash_comments SET parent_id=NULL WHERE parent_id=OLD.id;
END;

-- In-place autosaves must be resubmitted even when the revision ID is unchanged.
CREATE TRIGGER ck_resubmit AFTER UPDATE OF data ON revisions WHEN OLD.data IS NOT NEW.data BEGIN
 DELETE FROM ck_review WHERE revision=OLD.id;
 DELETE FROM ck_translation WHERE revision=OLD.id;
END;

CREATE UNIQUE INDEX ck_identity ON account(providerId,accountId);

CREATE INDEX ck_discussion ON _emdash_comments(collection,content_id,status,created_at);

CREATE INDEX ck_recent ON ec_posts(status,deleted_at,published_at);
