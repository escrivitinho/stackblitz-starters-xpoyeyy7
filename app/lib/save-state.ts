/**
 * Estado da gravação no Supabase, compartilhado com o aviso de nova versão:
 * a página só se atualiza sozinha quando não há nada esperando para ser salvo nem erro de gravação.
 */
export const saveState = { pending: false, error: false };
