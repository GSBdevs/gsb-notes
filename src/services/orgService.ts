import { supabase, hasSupabase } from './supabase'
import { adminService } from './adminService'
import { notesService } from './notesService'
import type { Org, OrgCandidate, OrgMember, OrgPeer, OrgRole } from '@/types'

/**
 * Grupos (doc 24, migração 0048) — ferramenta de teste, o banco só libera para o master
 * (`org_enabled()`). Entre membros do mesmo grupo, adicionar como contato não precisa de convite.
 * A UI nunca fala com o Supabase direto — tudo passa por aqui.
 */
export interface OrgService {
  /** Grupos que vejo (os meus; master/admin veem todos), com membros. */
  listOrgs(): Promise<Org[]>
  /** Cria o grupo; quem cria entra como gestor. Devolve o id. */
  createOrg(name: string): Promise<string>
  updateOrg(id: string, patch: { name?: string; autoContacts?: boolean }): Promise<void>
  archiveOrg(id: string): Promise<void>
  addMembers(orgId: string, userIds: string[], role?: OrgRole): Promise<void>
  setMemberRole(orgId: string, userId: string, role: OrgRole): Promise<void>
  removeMember(orgId: string, userId: string): Promise<void>
  /** Colegas dos meus grupos, com "já é contato?". */
  listPeers(): Promise<OrgPeer[]>
  /** Quem pode entrar num grupo (para gestor/admin escolher). */
  listCandidates(): Promise<OrgCandidate[]>
  /** Adiciona colegas do grupo como contato, sem convite. `userIds` nulo = todos. Devolve quantos. */
  addContacts(orgId: string, userIds: string[] | null): Promise<number>
}

// ── Supabase ─────────────────────────────────────────────────────────────────

interface OrgRow {
  id: string
  name: string
  color: string
  auto_contacts: boolean
  org_members: {
    user_id: string
    role: OrgRole
    profile: { display_name: string; avatar_color: string; avatar_url: string | null } | null
  }[]
}

function sb() {
  if (!supabase) throw new Error('Supabase não configurado.')
  return supabase
}

async function myId(): Promise<string> {
  const { data } = await sb().auth.getSession()
  const id = data.session?.user.id
  if (!id) throw new Error('Sessão expirada. Entre de novo.')
  return id
}

class SupabaseOrgService implements OrgService {
  async listOrgs(): Promise<Org[]> {
    const [me, role] = await Promise.all([myId(), adminService.getMyRole()])
    const isAdmin = role === 'master' || role === 'admin'
    const { data, error } = await sb()
      .from('orgs')
      .select(
        'id, name, color, auto_contacts, org_members(user_id, role, profile:profiles!org_members_user_id_fkey(display_name, avatar_color, avatar_url))',
      )
      .is('archived_at', null)
      .order('name')
    if (error) throw error
    return ((data ?? []) as unknown as OrgRow[]).map((o) => {
      const members: OrgMember[] = o.org_members
        .map((m) => ({
          userId: m.user_id,
          name: m.profile?.display_name ?? 'Usuário',
          color: m.profile?.avatar_color ?? '#FACC15',
          avatarUrl: m.profile?.avatar_url ?? null,
          role: m.role,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      return {
        id: o.id,
        name: o.name,
        color: o.color,
        autoContacts: o.auto_contacts,
        canManage: isAdmin || members.some((m) => m.userId === me && m.role === 'manager'),
        iAmMember: members.some((m) => m.userId === me),
        members,
      }
    })
  }

  async createOrg(name: string): Promise<string> {
    const me = await myId()
    const { data, error } = await sb().from('orgs').insert({ name: name.trim().slice(0, 80) }).select('id').single()
    if (error) throw error
    const id = (data as { id: string }).id
    const { error: mErr } = await sb().from('org_members').insert({ org_id: id, user_id: me, role: 'manager' })
    if (mErr) throw mErr
    return id
  }

  async updateOrg(id: string, patch: { name?: string; autoContacts?: boolean }): Promise<void> {
    const row: Record<string, unknown> = {}
    if (patch.name !== undefined) row.name = patch.name.trim().slice(0, 80)
    if (patch.autoContacts !== undefined) row.auto_contacts = patch.autoContacts
    const { error } = await sb().from('orgs').update(row).eq('id', id)
    if (error) throw error
  }

  async archiveOrg(id: string): Promise<void> {
    const { error } = await sb().from('orgs').update({ archived_at: new Date().toISOString() }).eq('id', id)
    if (error) throw error
  }

  async addMembers(orgId: string, userIds: string[], role: OrgRole = 'member'): Promise<void> {
    if (userIds.length === 0) return
    const { error } = await sb()
      .from('org_members')
      .upsert(
        userIds.map((user_id) => ({ org_id: orgId, user_id, role })),
        { onConflict: 'org_id,user_id', ignoreDuplicates: true },
      )
    if (error) throw error
  }

  async setMemberRole(orgId: string, userId: string, role: OrgRole): Promise<void> {
    const { error } = await sb().from('org_members').update({ role }).eq('org_id', orgId).eq('user_id', userId)
    if (error) throw error
  }

  async removeMember(orgId: string, userId: string): Promise<void> {
    const { error } = await sb().from('org_members').delete().eq('org_id', orgId).eq('user_id', userId)
    if (error) throw error
  }

  async listPeers(): Promise<OrgPeer[]> {
    const { data, error } = await sb().rpc('org_peers')
    if (error) throw error
    return (
      (data ?? []) as {
        org_id: string
        org_name: string
        org_color: string
        user_id: string
        display_name: string
        avatar_color: string
        avatar_url: string | null
        role: OrgRole
        is_contact: boolean
      }[]
    ).map((r) => ({
      orgId: r.org_id,
      orgName: r.org_name,
      orgColor: r.org_color,
      userId: r.user_id,
      name: r.display_name,
      color: r.avatar_color,
      avatarUrl: r.avatar_url,
      role: r.role,
      isContact: r.is_contact,
    }))
  }

  async listCandidates(): Promise<OrgCandidate[]> {
    const { data, error } = await sb().rpc('org_candidates')
    if (error) throw error
    return ((data ?? []) as { user_id: string; display_name: string; avatar_color: string; avatar_url: string | null }[]).map(
      (r) => ({ userId: r.user_id, name: r.display_name, color: r.avatar_color, avatarUrl: r.avatar_url }),
    )
  }

  async addContacts(orgId: string, userIds: string[] | null): Promise<number> {
    const { data, error } = await sb().rpc('org_add_contacts', { p_org: orgId, p_users: userIds })
    if (error) throw error
    return Number(data ?? 0)
  }
}

// ── Mock (sem .env): localStorage, para ver as telas no preview ─────────────

const MOCK_KEY = 'sb-notas.orgs.v1'
const ME = 'mock-me'

interface MockDb {
  orgs: { id: string; name: string; color: string; autoContacts: boolean; archived: boolean }[]
  members: { orgId: string; userId: string; role: OrgRole }[]
  contacts: string[]
}

function load(): MockDb {
  try {
    const raw = localStorage.getItem(MOCK_KEY)
    if (raw) return { orgs: [], members: [], contacts: [], ...JSON.parse(raw) }
  } catch {
    /* sem storage */
  }
  return { orgs: [], members: [], contacts: [] }
}
function save(db: MockDb) {
  try {
    localStorage.setItem(MOCK_KEY, JSON.stringify(db))
  } catch {
    /* sem storage */
  }
}
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()))

class MockOrgService implements OrgService {
  private async people(): Promise<OrgCandidate[]> {
    const users = await notesService.listLogisticsUsers()
    return users.map((u, i) => ({
      userId: i === 0 ? ME : u.userId,
      name: i === 0 ? 'Você' : u.name,
      color: u.color,
      avatarUrl: u.avatarUrl ?? null,
    }))
  }

  async listOrgs(): Promise<Org[]> {
    const db = load()
    const people = await this.people()
    return db.orgs
      .filter((o) => !o.archived)
      .map((o) => ({
        id: o.id,
        name: o.name,
        color: o.color,
        autoContacts: o.autoContacts,
        canManage: true,
        iAmMember: db.members.some((m) => m.orgId === o.id && m.userId === ME),
        members: db.members
          .filter((m) => m.orgId === o.id)
          .map((m) => {
            const p = people.find((x) => x.userId === m.userId)
            return { userId: m.userId, name: p?.name ?? 'Usuário', color: p?.color ?? '#FACC15', avatarUrl: p?.avatarUrl ?? null, role: m.role }
          }),
      }))
  }
  async createOrg(name: string) {
    const db = load()
    const id = newId()
    db.orgs.push({ id, name: name.trim(), color: '#FACC15', autoContacts: false, archived: false })
    db.members.push({ orgId: id, userId: ME, role: 'manager' })
    save(db)
    return id
  }
  async updateOrg(id: string, patch: { name?: string; autoContacts?: boolean }) {
    const db = load()
    db.orgs = db.orgs.map((o) =>
      o.id === id ? { ...o, ...(patch.name !== undefined ? { name: patch.name.trim() } : {}), ...(patch.autoContacts !== undefined ? { autoContacts: patch.autoContacts } : {}) } : o,
    )
    save(db)
  }
  async archiveOrg(id: string) {
    const db = load()
    db.orgs = db.orgs.map((o) => (o.id === id ? { ...o, archived: true } : o))
    save(db)
  }
  async addMembers(orgId: string, userIds: string[], role: OrgRole = 'member') {
    const db = load()
    for (const userId of userIds) {
      if (!db.members.some((m) => m.orgId === orgId && m.userId === userId)) db.members.push({ orgId, userId, role })
    }
    save(db)
  }
  async setMemberRole(orgId: string, userId: string, role: OrgRole) {
    const db = load()
    db.members = db.members.map((m) => (m.orgId === orgId && m.userId === userId ? { ...m, role } : m))
    save(db)
  }
  async removeMember(orgId: string, userId: string) {
    const db = load()
    db.members = db.members.filter((m) => !(m.orgId === orgId && m.userId === userId))
    save(db)
  }
  async listPeers(): Promise<OrgPeer[]> {
    const db = load()
    const people = await this.people()
    const mine = db.members.filter((m) => m.userId === ME).map((m) => m.orgId)
    const out: OrgPeer[] = []
    for (const o of db.orgs.filter((x) => !x.archived && mine.includes(x.id))) {
      for (const m of db.members.filter((x) => x.orgId === o.id && x.userId !== ME)) {
        const p = people.find((x) => x.userId === m.userId)
        out.push({
          orgId: o.id,
          orgName: o.name,
          orgColor: o.color,
          userId: m.userId,
          name: p?.name ?? 'Usuário',
          color: p?.color ?? '#FACC15',
          avatarUrl: p?.avatarUrl ?? null,
          role: m.role,
          isContact: db.contacts.includes(m.userId),
        })
      }
    }
    return out
  }
  async listCandidates() {
    return this.people()
  }
  async addContacts(orgId: string, userIds: string[] | null) {
    const db = load()
    const targets = db.members
      .filter((m) => m.orgId === orgId && m.userId !== ME && (!userIds || userIds.includes(m.userId)))
      .map((m) => m.userId)
      .filter((id) => !db.contacts.includes(id))
    db.contacts.push(...targets)
    save(db)
    return targets.length
  }
}

export const orgService: OrgService = hasSupabase ? new SupabaseOrgService() : new MockOrgService()
