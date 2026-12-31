-- A role change closes the old review relationship, even after reactivation.
DELETE FROM ck_review WHERE NOT EXISTS(
 SELECT 1 FROM users u WHERE u.id=ck_review.owner AND u.role=20 AND u.disabled=0
);

CREATE TRIGGER ck_revoke_review AFTER UPDATE OF role,disabled ON users
WHEN NEW.role<>OLD.role OR NEW.disabled<>OLD.disabled
BEGIN DELETE FROM ck_review WHERE owner=OLD.id; END;

-- A submit request can still be running when the role changes.
CREATE TRIGGER ck_review_eligible BEFORE INSERT ON ck_review
WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.owner AND role=20 AND disabled=0)
BEGIN SELECT RAISE(ABORT,'Contributor access revoked'); END;

CREATE TRIGGER ck_inactive_author BEFORE UPDATE ON ec_posts
WHEN NEW.status IN ('published','scheduled')
 AND (NEW.status<>OLD.status OR NEW.live_revision_id IS NOT OLD.live_revision_id)
 AND EXISTS(SELECT 1 FROM users WHERE id=OLD.author_id AND (disabled=1 OR role<20))
BEGIN SELECT RAISE(ABORT,'Author access revoked'); END;
