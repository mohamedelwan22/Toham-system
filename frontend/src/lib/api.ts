import axios from 'axios';

export const api = axios.create({ baseURL: '/api' });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (error) => {
    if (error?.response?.status === 401) {
      localStorage.removeItem('token');
      if (!location.pathname.startsWith('/login')) location.href = '/login';
    }
    return Promise.reject(error);
  },
);

export function errorMessage(error: unknown): string {
  const e = error as { response?: { data?: { error?: string } } };
  return e?.response?.data?.error ?? 'حصل خطأ غير متوقع';
}

export type OfferStatus =
  | 'draft'
  | 'sent'
  | 'followup_1'
  | 'followup_2'
  | 'followup_3'
  | 'approved'
  | 'rejected';

export type OpportunityStatus = 'opportunity' | 'lead' | 'offer_sent' | 'approved' | 'rejected';
