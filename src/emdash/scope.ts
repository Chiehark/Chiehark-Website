import { AsyncLocalStorage } from "node:async_hooks";
import {
  OperationNodeTransformer,
  QueryNode,
  sql,
  type SelectQueryNode,
  type KyselyPlugin,
} from "kysely";

// Scope only this request, never a shared Worker isolate or the cron runner.
export const ownerScope = new AsyncLocalStorage<string>();
class OwnedRows extends OperationNodeTransformer {
  constructor(private owner: string) {
    super();
  }
  protected override transformSelectQuery(node: SelectQueryNode): SelectQueryNode {
    let next = super.transformSelectQuery(node);
    for (const source of next.from?.froms ?? []) {
      const table = source.kind === "AliasNode" ? (source as any).node : source;
      if (table.kind !== "TableNode") continue;
      const name = table.table.identifier.name as string;
      const alias = source.kind === "AliasNode" ? (source as any).alias.name : name;
      if (name === "media" || name === "ec_posts" || name === "ec_pages") {
        next = QueryNode.cloneWithWhere(
          next,
          sql`${sql.ref(alias + ".author_id")} = ${this.owner}`.toOperationNode(),
        );
      }
      if (name === "revisions") {
        next = QueryNode.cloneWithWhere(
          next,
          sql`${sql.ref(alias + ".entry_id")} IN (select id from ec_posts where author_id=${this.owner} union select id from ec_pages where author_id=${this.owner})`.toOperationNode(),
        );
      }
    }
    return next;
  }
}
export function scope(): KyselyPlugin {
  const owner = ownerScope.getStore();
  const filter = owner ? new OwnedRows(owner) : null;
  return {
    transformQuery: ({ node }) => (filter ? filter.transformNode(node) : node),
    async transformResult({ result }) {
      return result;
    },
  };
}

// EmDash emits raw SQL for the activity feed and calendar. Restrict before LIMIT.
export function ownerPredicate() {
  const owner = ownerScope.getStore();
  return owner ? sql`AND author_id=${owner}` : sql``;
}
