import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { orgService } from '@/services/orgService'
import type { OrgRole } from '@/types'

/** Grupos (doc 24). `enabled` = sou master (ferramenta de teste). */

const ORGS = ['orgs'] as const
const PEERS = ['org-peers'] as const
const CANDIDATES = ['org-candidates'] as const

export function useOrgs(enabled: boolean) {
  return useQuery({ queryKey: ORGS, queryFn: () => orgService.listOrgs(), enabled, staleTime: 30_000 })
}

export function useOrgPeers(enabled: boolean) {
  return useQuery({ queryKey: PEERS, queryFn: () => orgService.listPeers(), enabled, staleTime: 30_000 })
}

export function useOrgCandidates(enabled: boolean) {
  return useQuery({ queryKey: CANDIDATES, queryFn: () => orgService.listCandidates(), enabled, staleTime: 60_000 })
}

/** Qualquer mudança de grupo afeta a lista de grupos e a de colegas. */
function useOrgMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ORGS })
      qc.invalidateQueries({ queryKey: PEERS })
    },
  })
}

export const useCreateOrg = () => useOrgMutation((name: string) => orgService.createOrg(name))
export const useUpdateOrg = () =>
  useOrgMutation(({ id, patch }: { id: string; patch: { name?: string; autoContacts?: boolean } }) => orgService.updateOrg(id, patch))
export const useArchiveOrg = () => useOrgMutation((id: string) => orgService.archiveOrg(id))
export const useAddOrgMembers = () =>
  useOrgMutation(({ orgId, userIds, role }: { orgId: string; userIds: string[]; role?: OrgRole }) =>
    orgService.addMembers(orgId, userIds, role),
  )
export const useSetOrgMemberRole = () =>
  useOrgMutation(({ orgId, userId, role }: { orgId: string; userId: string; role: OrgRole }) =>
    orgService.setMemberRole(orgId, userId, role),
  )
export const useRemoveOrgMember = () =>
  useOrgMutation(({ orgId, userId }: { orgId: string; userId: string }) => orgService.removeMember(orgId, userId))

/** Adiciona colegas como contato (sem convite) e atualiza a lista de Pessoas. */
export function useAddOrgContacts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ orgId, userIds }: { orgId: string; userIds: string[] | null }) => orgService.addContacts(orgId, userIds),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: PEERS })
      qc.invalidateQueries({ queryKey: ['people'] })
    },
  })
}
