// 4.29: the shared names of the Пульт for the type check (tsconfig.json). Only types — nothing of it runs.
// Plain JavaScript files refer to them in JSDoc: /** @param {User} u @param {PermKey} key */.

/** A person's base role: what he sees (access.js ROLES). */
type RoleBase = 'director' | 'gip' | 'chief' | 'specialist';
/** A role a new one is made on (the director is not tuned). */
type TunableBase = 'gip' | 'chief' | 'specialist';
/** A right of the table «роли × права» (access.js PERMS). A new right is added here and in PERMS. */
type PermKey = 'allProjects' | 'customerMoney' | 'money' | 'contacts' | 'createTasks' | 'editTasks' | 'deleteTasks'
  | 'catalog' | 'cabinet' | 'users' | 'orgStructure' | 'dataTools';
/** A collection of the base (store-core.js COLLECTIONS). */
type Collection = 'projects' | 'contractors' | 'tasks' | 'users' | 'chats' | 'depts' | 'orgs' | 'remarks' | 'letters' | 'roles' | 'checklists';

interface Perm {
  key: PermKey;
  label: string;
  hint?: string;
  bases: TunableBase[];
  def: Partial<Record<TunableBase, boolean>>;
}
interface User {
  id?: string;
  name?: string;
  role: RoleBase | string;
  roleId?: string;
  directions?: string[];
  chiefId?: string;
  canSeeBudget?: boolean;
  canSeeContacts?: boolean;
  deletedAt?: string;
  [field: string]: any;
}
/** A role of the table: a tuning of a built-in one (id = the base) or an own role on a base. */
interface RoleDoc {
  id?: string;
  label?: string;
  base: TunableBase | string;
  perms?: Partial<Record<PermKey, boolean>>;
  deletedAt?: string;
  [field: string]: any;
}
/** One change of the base (store-core.js applyOp). */
interface Op {
  type: 'set' | 'update' | 'delete';
  col: Collection;
  id: string;
  data?: Record<string, any>;
}

// UMD modules put themselves on the window when not loaded by require().
interface Window {
  Access: any;
  StoreCore: any;
  createCore: any;
  createCabinetRules: any;
  Logic: any;
}
