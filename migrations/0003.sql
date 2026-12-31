-- Disabled accounts can be reactivated. Deleted identities only retain a CMS placeholder.
CREATE VIEW ck_members AS
 SELECT u.id,u.name,u.email,u.role,u.disabled FROM users u INNER JOIN user a ON a.id=u.id;
