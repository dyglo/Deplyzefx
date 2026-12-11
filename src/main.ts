import { mount } from 'svelte';
import App from './App.svelte';
import './style.css';
import { inject } from '@vercel/analytics';

// Initialize Vercel Web Analytics
inject({ mode: 'auto' });

mount(App, { target: document.getElementById('app')! });
