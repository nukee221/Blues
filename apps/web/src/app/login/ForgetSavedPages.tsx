'use client';
import { useEffect } from 'react';
import { forgetSavedPages } from '@/lib/savedPages';

/** On the sign-in page, drop any saved home screen or rounds left from the last person signed in on this phone. */
export default function ForgetSavedPages() {
  useEffect(() => void forgetSavedPages(), []);
  return null;
}
