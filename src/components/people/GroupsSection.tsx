import { useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { initialsFromName } from '@/lib/constants'
import {
  useAddOrgContacts,
  useAddOrgMembers,
  useArchiveOrg,
  useCreateOrg,
  useOrgCandidates,
  useOrgPeers,
  useOrgs,
  useRemoveOrgMember,
  useSetOrgMemberRole,
  useUpdateOrg,
} from '@/hooks/useOrgs'
import type { Org, OrgPeer } from '@/types'
import { Avatar, Toggle } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { Icon } from '@/components/ui/Icon'

/**
 * Grupos (doc 24) na tela Pessoas — FERRAMENTA DE TESTE, só o master vê.
 * Colegas do mesmo grupo viram contato sem convite ("Adicionar" / "Adicionar todos").
 * Master/admin criam grupos; master/admin e o gestor do grupo mexem nos membros.
 */
export function GroupsSection({ isAdmin }: { isAdmin: boolean }) {
  const { data: orgs = [], isLoading } = useOrgs(true)
  const { data: peers = [] } = useOrgPeers(true)
  const addContacts = useAddOrgContacts()
  const createOrg = useCreateOrg()
  const showToast = useAppStore((s) => s.showToast)
  const [managing, setManaging] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')

  const add = (orgId: string, userIds: string[] | null) =>
    addContacts.mutate(
      { orgId, userIds },
      {
        onSuccess: (n) =>
          showToast(n === 0 ? 'Todos já eram seus contatos' : n === 1 ? '1 contato adicionado' : `${n} contatos adicionados`),
        onError: (e) => showToast(e instanceof Error ? e.message : 'Não foi possível adicionar'),
      },
    )

  const submitNew = () => {
    const n = name.trim()
    if (!n) return
    createOrg.mutate(n, {
      onSuccess: (id) => {
        setName('')
        setCreating(false)
        setManaging(id as string)
      },
      onError: (e) => showToast(e instanceof Error ? e.message : 'Não foi possível criar o grupo'),
    })
  }

  const managed = orgs.find((o) => o.id === managing) ?? null

  return (
    <section className="mb-[26px]">
      <div className="mb-2.5 flex items-center gap-2">
        <h3 className="flex-1 text-[13px] font-semibold uppercase tracking-[.05em] text-text-muted">
          Grupos <span className="rounded-full border border-border-strong px-1.5 py-px text-[10px] normal-case tracking-normal">teste</span>
        </h3>
        {isAdmin && (
          <button
            onClick={() => setCreating((v) => !v)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] font-semibold text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
          >
            <Icon name="plus" size={14} /> Novo grupo
          </button>
        )}
      </div>

      {creating && (
        <div className="mb-3 flex gap-2">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submitNew()}
            placeholder="Nome do grupo (ex.: Grupo SB)"
            maxLength={80}
            className="h-10 min-w-0 flex-1 rounded-md border border-border bg-bg-base px-3 text-sm text-text-primary outline-none focus:border-accent"
          />
          <button
            onClick={submitNew}
            disabled={!name.trim() || createOrg.isPending}
            className="h-10 rounded-md bg-accent px-4 text-[13px] font-semibold text-text-on-accent hover:bg-accent-hover disabled:opacity-50"
          >
            Criar
          </button>
        </div>
      )}

      {isLoading ? (
        <p className="text-[13px] text-text-muted">Carregando grupos…</p>
      ) : orgs.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-5 text-center text-[13px] text-text-muted">
          {isAdmin ? 'Nenhum grupo ainda. Crie um para juntar as pessoas da mesma empresa.' : 'Você não está em nenhum grupo.'}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {orgs.map((o) => (
            <GroupCard
              key={o.id}
              org={o}
              peers={peers.filter((p) => p.orgId === o.id)}
              busy={addContacts.isPending}
              onAdd={(ids) => add(o.id, ids)}
              onManage={() => setManaging(o.id)}
            />
          ))}
        </div>
      )}

      {managed && <ManageGroupModal org={managed} onClose={() => setManaging(null)} />}
    </section>
  )
}

function GroupCard({
  org,
  peers,
  busy,
  onAdd,
  onManage,
}: {
  org: Org
  peers: OrgPeer[]
  busy: boolean
  onAdd: (userIds: string[] | null) => void
  onManage: () => void
}) {
  const pending = peers.filter((p) => !p.isContact)

  return (
    <div className="rounded-md border border-border bg-bg-elevated p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <span className="h-3 w-3 flex-none rounded-full" style={{ background: org.color }} />
        <span className="min-w-0 flex-1 break-words text-[14.5px] font-semibold">{org.name}</span>
        <span className="text-[12px] text-text-muted">
          {org.members.length} {org.members.length === 1 ? 'pessoa' : 'pessoas'}
        </span>
        {org.canManage && (
          <button
            onClick={onManage}
            title="Gerenciar grupo"
            className="grid h-8 w-8 place-items-center rounded-md text-text-muted transition-colors hover:bg-bg-elevated-2 hover:text-text-primary"
          >
            <Icon name="settings" size={15} />
          </button>
        )}
      </div>

      {!org.iAmMember ? (
        <p className="text-[12.5px] text-text-muted">Você gerencia este grupo, mas não faz parte dele.</p>
      ) : peers.length === 0 ? (
        <p className="text-[12.5px] text-text-muted">Só você neste grupo por enquanto.</p>
      ) : (
        <>
          {pending.length > 1 && (
            <button
              onClick={() => onAdd(null)}
              disabled={busy}
              className="mb-2.5 inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3 text-[13px] font-semibold text-text-on-accent hover:bg-accent-hover disabled:opacity-60"
            >
              <Icon name="users" size={14} /> Adicionar todos ({pending.length})
            </button>
          )}
          <div className="flex flex-col gap-1.5">
            {peers.map((p) => (
              <div key={p.userId} className="flex items-center gap-2.5 rounded-md bg-bg-base px-2.5 py-2">
                <Avatar initials={initialsFromName(p.name)} color={p.color} src={p.avatarUrl ?? undefined} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium">{p.name}</div>
                  {p.role === 'manager' && <div className="text-[11.5px] text-text-muted">Gestor</div>}
                </div>
                {p.isContact ? (
                  <span className="rounded-full bg-bg-elevated-2 px-2.5 py-1 text-[11.5px] font-semibold text-text-muted">Contato</span>
                ) : (
                  <button
                    onClick={() => onAdd([p.userId])}
                    disabled={busy}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-border-strong px-2.5 text-[12.5px] font-semibold text-text-primary hover:border-accent disabled:opacity-60"
                  >
                    <Icon name="user-plus" size={13} /> Adicionar
                  </button>
                )}
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11.5px] text-text-muted">Entre colegas do grupo não precisa de convite. A pessoa recebe um aviso.</p>
        </>
      )}
    </div>
  )
}

function ManageGroupModal({ org, onClose }: { org: Org; onClose: () => void }) {
  const me = useAppStore((s) => s.userId)
  const showToast = useAppStore((s) => s.showToast)
  const { data: candidates = [] } = useOrgCandidates(true)
  const update = useUpdateOrg()
  const archive = useArchiveOrg()
  const addMembers = useAddOrgMembers()
  const setRole = useSetOrgMemberRole()
  const remove = useRemoveOrgMember()
  const [name, setName] = useState(org.name)
  const [pick, setPick] = useState('')
  const [confirmArchive, setConfirmArchive] = useState(false)

  const memberIds = new Set(org.members.map((m) => m.userId))
  const available = candidates.filter((c) => !memberIds.has(c.userId))
  const onErr = (e: unknown) => showToast(e instanceof Error ? e.message : 'Não foi possível salvar')

  const saveName = () => {
    const n = name.trim()
    if (n && n !== org.name) update.mutate({ id: org.id, patch: { name: n } }, { onError: onErr })
  }

  return (
    <Modal title="Gerenciar grupo" onClose={onClose} maxWidth={520}>
      <div className="flex flex-col gap-5 p-5">
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-text-secondary">Nome</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && saveName()}
            maxLength={80}
            className="h-10 w-full rounded-md border border-border bg-bg-base px-3 text-sm text-text-primary outline-none focus:border-accent"
          />
        </div>

        <div className="flex items-center gap-3 rounded-md border border-border bg-bg-elevated px-3.5 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold">Contatos automáticos</div>
            <div className="text-[12px] text-text-muted">Quem entrar no grupo já vira contato de todos.</div>
          </div>
          <Toggle
            checked={org.autoContacts}
            onChange={() => update.mutate({ id: org.id, patch: { autoContacts: !org.autoContacts } }, { onError: onErr })}
          />
        </div>

        <div>
          <div className="mb-2 text-[13px] font-semibold text-text-secondary">Membros · {org.members.length}</div>
          <div className="flex flex-col gap-1.5">
            {org.members.map((m) => (
              <div key={m.userId} className="flex flex-wrap items-center gap-2.5 rounded-md bg-bg-base px-2.5 py-2">
                <Avatar initials={initialsFromName(m.name)} color={m.color} src={m.avatarUrl ?? undefined} size={30} />
                <span className="min-w-0 flex-1 basis-[120px] truncate text-[13.5px] font-medium">
                  {m.name}
                  {m.userId === me && <span className="text-text-muted"> (você)</span>}
                </span>
                <div className="flex flex-none items-center rounded-md border border-border bg-bg-elevated p-0.5">
                  {(['member', 'manager'] as const).map((r) => (
                    <button
                      key={r}
                      onClick={() => r !== m.role && setRole.mutate({ orgId: org.id, userId: m.userId, role: r }, { onError: onErr })}
                      aria-pressed={m.role === r}
                      className={`rounded-[5px] px-2 py-1 text-[11.5px] font-semibold ${
                        m.role === r ? 'bg-accent text-text-on-accent' : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {r === 'member' ? 'Membro' : 'Gestor'}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => remove.mutate({ orgId: org.id, userId: m.userId }, { onError: onErr })}
                  title="Tirar do grupo"
                  aria-label={`Tirar ${m.name} do grupo`}
                  className="grid h-8 w-8 flex-none place-items-center rounded-md text-text-muted hover:text-danger"
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
            ))}
          </div>

          <div className="mt-3 flex gap-2">
            <select
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              className="h-10 min-w-0 flex-1 rounded-md border border-border bg-bg-base px-2.5 text-sm text-text-primary outline-none focus:border-accent"
              aria-label="Pessoa para adicionar"
            >
              <option value="">Adicionar pessoa ao grupo…</option>
              {available.map((c) => (
                <option key={c.userId} value={c.userId}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                if (!pick) return
                addMembers.mutate({ orgId: org.id, userIds: [pick] }, { onSuccess: () => setPick(''), onError: onErr })
              }}
              disabled={!pick || addMembers.isPending}
              className="grid h-10 w-10 flex-none place-items-center rounded-md bg-accent text-text-on-accent hover:bg-accent-hover disabled:opacity-50"
              aria-label="Adicionar ao grupo"
            >
              <Icon name="plus" size={16} />
            </button>
          </div>
          <p className="mt-1.5 text-[11.5px] text-text-muted">Sair do grupo não desfaz os contatos já criados.</p>
        </div>

        <div className="border-t border-border pt-4">
          <button
            onClick={() => {
              if (!confirmArchive) {
                setConfirmArchive(true)
                setTimeout(() => setConfirmArchive(false), 3500)
                return
              }
              archive.mutate(org.id, { onSuccess: onClose, onError: onErr })
            }}
            className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-[13px] font-semibold transition-colors ${
              confirmArchive ? 'border-[var(--danger)] text-danger' : 'border-border text-text-secondary hover:text-danger'
            }`}
          >
            <Icon name="trash-2" size={14} /> {confirmArchive ? 'Toque de novo para arquivar' : 'Arquivar grupo'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
