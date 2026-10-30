const env = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env : ((typeof process !== 'undefined' && process.env) ? process.env : {}) as any;

export const WORKER_BASE_URL = 
  env.VITE_WORKER_URL || 'https://e-bookbdbackend.pasamaraooo49.workers.dev';

export const SUPABASE_URL = 
  env.VITE_SUPABASE_URL || 'https://msuetondmaoivismldpy.supabase.co';

export const SUPABASE_ANON_KEY = 
  env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1zdWV0b25kbWFvaXZpc21sZHB5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI5MTgwODMsImV4cCI6MjEwODQ5NDA4M30.WfZtHf2N6mV7uGnXQIVWRbSjK4jEcgPN_z_TrNgMpWo';

