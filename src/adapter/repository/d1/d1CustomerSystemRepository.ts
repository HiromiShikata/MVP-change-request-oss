import type {
  CustomerDetail,
  CustomerPermissionScope,
  CustomerSystemRepository,
  CustomerSystemSummary,
} from "../../../domain/usecase/adapter-interface/repository/customerSystemRepository";

type CustomerRow = { id: string; name: string; status: "active" | "inactive" };
type SystemRow = {
  id: string;
  customerId: string;
  customerName: string;
  name: string;
  product: string | null;
  version: string | null;
};
export class D1CustomerSystemRepository implements CustomerSystemRepository {
  constructor(private readonly database: D1Database) {}
  private permissionSql(
    scopes: CustomerPermissionScope[],
    customerExpression: string,
  ) {
    const clauses = scopes
      .map(
        () =>
          `(rp.permission_code = ? AND (NOT EXISTS (SELECT 1 FROM role_customers rc0 WHERE rc0.role_id = r.id) OR EXISTS (SELECT 1 FROM role_customers rc1 WHERE rc1.role_id = r.id AND rc1.customer_id = ${customerExpression})))`,
      )
      .join(" OR ");
    return `EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=? AND r.tenant_id=? AND (${clauses}))`;
  }
  private async unrestricted(
    tenantId: string,
    actorId: string,
    scopes: CustomerPermissionScope[],
  ) {
    const sql = `SELECT 1 FROM users u WHERE u.id=? AND u.tenant_id=? AND (EXISTS (SELECT 1 FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=u.id AND r.fixed=1) OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=u.id AND r.tenant_id=u.tenant_id AND rp.permission_code IN (${scopes.map(() => "?").join(",")}) AND NOT EXISTS (SELECT 1 FROM role_customers rc WHERE rc.role_id=r.id))) LIMIT 1`;
    return Boolean(
      await this.database
        .prepare(sql)
        .bind(actorId, tenantId, ...scopes)
        .first(),
    );
  }
  async customerAllowed(
    tenantId: string,
    actorId: string,
    referenceId: string,
    scopes: CustomerPermissionScope[],
  ) {
    const customerIdSql = `(SELECT c.id FROM customers c WHERE c.tenant_id=? AND c.id=? UNION SELECT s.customer_id FROM customer_systems s WHERE s.tenant_id=? AND s.id=?)`;
    const sql = `SELECT 1 FROM users u WHERE u.id=? AND u.tenant_id=? AND (?='' OR EXISTS (SELECT 1 FROM customers c WHERE c.id=? AND c.tenant_id=u.tenant_id) OR EXISTS (SELECT 1 FROM customer_systems s WHERE s.id=? AND s.tenant_id=u.tenant_id)) AND (EXISTS (SELECT 1 FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=u.id AND r.fixed=1) OR EXISTS (SELECT 1 FROM role_customers rc WHERE rc.customer_id IN ${customerIdSql} AND rc.role_id IN (SELECT r.id FROM roles r JOIN user_roles ur ON ur.role_id=r.id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=? AND r.tenant_id=? AND rp.permission_code IN (${scopes.map(() => "?").join(",")}))) OR EXISTS (SELECT 1 FROM roles r JOIN user_roles ur ON ur.role_id=r.id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=? AND r.tenant_id=? AND rp.permission_code IN (${scopes.map(() => "?").join(",")}) AND NOT EXISTS (SELECT 1 FROM role_customers rc WHERE rc.role_id=r.id)))`;
    const values: unknown[] = [
      actorId,
      tenantId,
      referenceId,
      referenceId,
      referenceId,
      tenantId,
      referenceId,
      tenantId,
      referenceId,
      actorId,
      tenantId,
      ...scopes,
      actorId,
      tenantId,
      ...scopes,
    ];
    return Boolean(
      await this.database
        .prepare(sql)
        .bind(...values)
        .first(),
    );
  }
  async listCustomers(
    tenantId: string,
    actorId: string,
    scopes: CustomerPermissionScope[],
  ) {
    const all = await this.unrestricted(tenantId, actorId, scopes);
    const rows = await this.database
      .prepare(
        `SELECT id,name,status FROM customers WHERE tenant_id=? ${all ? "" : `AND id IN (SELECT rc.customer_id FROM role_customers rc JOIN user_roles ur ON ur.role_id=rc.role_id JOIN role_permission_scopes rp ON rp.role_id=rc.role_id WHERE ur.user_id=? AND rp.permission_code IN (${scopes.map(() => "?").join(",")}))`} ORDER BY name`,
      )
      .bind(...([tenantId, ...(all ? [] : [actorId, ...scopes])] as unknown[]))
      .all<CustomerRow>();
    return this.withSystems(tenantId, rows.results);
  }
  private async withSystems(tenantId: string, customers: CustomerRow[]) {
    const systems = await this.database
      .prepare(
        "SELECT s.id,s.customer_id customerId,c.name customerName,s.name,s.product,s.version FROM customer_systems s JOIN customers c ON c.id=s.customer_id WHERE s.tenant_id=? ORDER BY c.name,s.name",
      )
      .bind(tenantId)
      .all<SystemRow>();
    return customers.map((customer) => ({
      ...customer,
      systems: systems.results
        .filter((system) => system.customerId === customer.id)
        .map(({ id, customerId, name, product, version }) => ({
          id,
          customerId,
          name,
          product,
          version,
        })),
    }));
  }
  async getCustomer(
    tenantId: string,
    actorId: string,
    scopes: CustomerPermissionScope[],
    customerId: string,
  ) {
    const list = await this.listCustomers(tenantId, actorId, scopes);
    return list.find((customer) => customer.id === customerId) ?? null;
  }
  async createCustomer(
    tenantId: string,
    name: string,
    status: "active" | "inactive",
  ) {
    const id = crypto.randomUUID();
    await this.database
      .prepare(
        "INSERT INTO customers(id,tenant_id,name,status,created_at) VALUES(?,?,?,?,?)",
      )
      .bind(id, tenantId, name, status, new Date().toISOString())
      .run();
    return { id, name, status, systems: [] };
  }
  async updateCustomer(
    tenantId: string,
    customerId: string,
    name: string,
    status: "active" | "inactive",
  ) {
    const result = await this.database
      .prepare(
        "UPDATE customers SET name=?,status=? WHERE id=? AND tenant_id=?",
      )
      .bind(name, status, customerId, tenantId)
      .run();
    if (!result.meta.changes) return null;
    const row = await this.database
      .prepare(
        "SELECT id,name,status FROM customers WHERE id=? AND tenant_id=?",
      )
      .bind(customerId, tenantId)
      .first<CustomerRow>();
    return row
      ? {
          ...row,
          systems: (await this.withSystems(tenantId, [row]))[0]?.systems ?? [],
        }
      : null;
  }
  async listSystems(
    tenantId: string,
    actorId: string,
    scopes: CustomerPermissionScope[],
  ) {
    const all = await this.unrestricted(tenantId, actorId, scopes);
    const query = `SELECT s.id,s.customer_id customerId,c.name customerName,s.name,s.product,s.version FROM customer_systems s JOIN customers c ON c.id=s.customer_id WHERE s.tenant_id=? ${all ? "" : `AND s.customer_id IN (SELECT rc.customer_id FROM role_customers rc JOIN user_roles ur ON ur.role_id=rc.role_id JOIN role_permission_scopes rp ON rp.role_id=rc.role_id WHERE ur.user_id=? AND rp.permission_code IN (${scopes.map(() => "?").join(",")}))`} ORDER BY c.name,s.name`;
    return (
      await this.database
        .prepare(query)
        .bind(
          ...([tenantId, ...(all ? [] : [actorId, ...scopes])] as unknown[]),
        )
        .all<SystemRow>()
    ).results;
  }
  async createSystem(
    tenantId: string,
    customerId: string,
    name: string,
    product: string | null,
    version: string | null,
  ) {
    const id = crypto.randomUUID();
    const result = await this.database
      .prepare(
        "INSERT INTO customer_systems(id,customer_id,tenant_id,name,product,version) SELECT ?,c.id,?,?,?,? FROM customers c WHERE c.id=? AND c.tenant_id=?",
      )
      .bind(id, tenantId, name, product, version, customerId, tenantId)
      .run();
    if (!result.meta.changes) throw new Error("customer is outside the tenant");
    return (await this.database
      .prepare(
        "SELECT s.id,s.customer_id customerId,c.name customerName,s.name,s.product,s.version FROM customer_systems s JOIN customers c ON c.id=s.customer_id AND c.tenant_id=s.tenant_id WHERE s.id=? AND s.tenant_id=?",
      )
      .bind(id, tenantId)
      .first<CustomerSystemSummary>()) as CustomerSystemSummary;
  }
  async updateSystem(
    tenantId: string,
    systemId: string,
    name: string,
    product: string | null,
    version: string | null,
  ) {
    const result = await this.database
      .prepare(
        "UPDATE customer_systems SET name=?,product=?,version=? WHERE id=? AND tenant_id=?",
      )
      .bind(name, product, version, systemId, tenantId)
      .run();
    if (!result.meta.changes) return null;
    return (
      (await this.database
        .prepare(
          "SELECT s.id,s.customer_id customerId,c.name customerName,s.name,s.product,s.version FROM customer_systems s JOIN customers c ON c.id=s.customer_id WHERE s.id=? AND s.tenant_id=?",
        )
        .bind(systemId, tenantId)
        .first<CustomerSystemSummary>()) ?? null
    );
  }
}
