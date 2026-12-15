import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

export async function currentUser() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const id = session.user.id;
  const [p, s] = await Promise.all([
    sb.from('profiles').select('username,display_name,must_change_password').eq('id', id).single(),
    sb.from('account_status').select('status').eq('user_id', id).single(),
  ]);
  if (p.error || s.error) throw p.error || s.error;
  if (s.data.status !== 'active') { await sb.auth.signOut(); return null; }
  return { id, ...p.data };
}
