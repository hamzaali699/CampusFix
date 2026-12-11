import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.DEV ? import.meta.env.VITE_API_URL || '/api' : '/api',
  withCredentials: true,
  timeout: 10000,
});

export function errorMessage(error) {
  if (error.response?.status === 413) {
    return error.response.data?.message || 'The upload is too large. Choose a smaller photograph.';
  }
  return error.response?.data?.message || 'CampusFix is unavailable. Please try again.';
}
