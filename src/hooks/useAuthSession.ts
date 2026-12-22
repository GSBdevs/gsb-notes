import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/store/useAppStore'

/**
 * Liga a sessão do Supabase Auth ao estado do app (Fase 2). Sem Supabase (.env vazio),
 * não faz nada — o modo mock usa o login local do store.
 * - Hidrata `authed` a partir da sessão real (boot + mudanças).
 * - Carrega o perfil do banco (`profiles`) para o store.
 * - Lê a exigência de trocar a senha (conta criada ou senha redefinida pelo master).
 * - Ao trocar de usuário/logout, limpa o cache de dados.
 */
export function useAuthSession() {
  const setAuthed = useAppStore((s) => s.setAuthed)
  const setProfile = useAppStore((s) => s.setProfile)
  const setUserId = useAppStore((s) => s.setUserId)
  const setMustChangePassword = useAppStore((s) => s.setMustChangePassword)
  const qc = useQueryClient()

  useEffect(() => {
    if (!supabase) return
    let active = true
    // undefined = ainda não sei; null = deslogado.
    let lastUserId: string | null | undefined

    const hydrateProfile = async (userId: string) => {
      const { data } = await supabase!
        .from('profiles')
        .select('display_name, avatar_color, avatar_url')
        .eq('id', userId)
        .maybeSingle()
      if (!active || !data) return
      setProfile({
        name: data.display_name ?? 'Usuário',
        color: data.avatar_color ?? '#FACC15',
        avatarUrl: data.avatar_url ?? null,
      })
    }

    /**
     * Só reage quando a CONTA muda. O supabase-js emite SIGNED_IN toda vez que a janela volta a ficar
     * visível e TOKEN_REFRESHED a cada hora; recarregar tudo nesses casos estourava o egress (doc 25).
     */
    const onUser = (id: string | null) => {
      if (id === lastUserId) return
      const switched = lastUserId !== undefined
      lastUserId = id
      if (id) void hydrateProfile(id)
      // Troca de conta/logout: descarta dados em cache do usuário anterior.
      if (switched) void qc.invalidateQueries()
    }

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setAuthed(!!data.session)
      setUserId(data.session?.user.id ?? null)
      setMustChangePassword(!!data.session?.user.user_metadata?.must_change_password)
      onUser(data.session?.user.id ?? null)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return
      setAuthed(!!session)
      setUserId(session?.user.id ?? null)
      setMustChangePassword(!!session?.user.user_metadata?.must_change_password)
      onUser(session?.user.id ?? null)
    })

    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [setAuthed, setProfile, setUserId, setMustChangePassword, qc])
}
