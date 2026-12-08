const projectId = 'hgwhtxngwdpjlvehcytl'
const SUPABASE_URL = 'https://' + projectId + '.supabase.co'
const SUPABASE_KEY = 'sb_publishable_P-W-kLxdG30fdRitGQsDLA_l6ReIwvz'

export const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)

