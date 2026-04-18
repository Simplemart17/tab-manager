// Authentication helpers for the newtab page

import { showNotification } from './utils.js';

/**
 * Authentication helper function with retry logic
 *
 * NOTE: This app requires authentication. All users must be logged in.
 * If authentication fails, the user is redirected to the login page.
 */
export async function checkAuthenticationWithRetry(maxRetries = 3, delayMs = 1000) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    if (!navigator.onLine) {
      // console.log("Offline mode: skipping authentication check");
      // Use offline logic immediately
      const result = await new Promise(resolve => {
        chrome.storage.local.get(['cachedUser'], resolve);
      });

      if (result.cachedUser) {
        return {
          authenticated: true,
          user: result.cachedUser,
          session: { user: result.cachedUser },
          offline: true
        };
      }
      // If offline and no cached user, we can't do anything
      return { authenticated: false, user: null, session: null };
    }

    try {
      // console.log(`Authentication check attempt ${attempt}/${maxRetries}`);

      const sessionResp = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('Session check timeout'));
        }, 5000); // 5 second timeout

        chrome.runtime.sendMessage({ action: 'authGetSession' }, (response) => {
          clearTimeout(timeout);
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(response);
          }
        });
      });

      if (sessionResp?.success && sessionResp?.data?.session?.user) {
        return {
          authenticated: true,
          user: sessionResp.data.session.user,
          session: sessionResp.data.session,
        };
      }

      // If we get a successful response but no session, user is not authenticated
      if (sessionResp?.success && !sessionResp?.data?.session) {
        console.log('No active session found');
        return { authenticated: false, user: null, session: null };
      }

      // If we get an error response, log it and potentially retry
      if (sessionResp?.error) {
        console.warn(
          `Session check failed (attempt ${attempt}):`,
          sessionResp.error
        );
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
      }
    } catch (error) {
      console.error(`Authentication check error (attempt ${attempt}):`, error);
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
    }
  }

  // All retries failed
  console.error('All authentication attempts failed');

  // OFFLINE FALLBACK: If offline, try to use cached user
  if (!navigator.onLine) {
    console.log('Offline mode: checking for cached user');
    const result = await new Promise(resolve => {
      chrome.storage.local.get(['cachedUser'], resolve);
    });

    if (result.cachedUser) {
      console.log('Using cached user for offline mode');
      // Don't show notification here as it might be annoying on every check
      // We'll let the UI indicate offline status if needed
      return {
        authenticated: true,
        user: result.cachedUser,
        session: { user: result.cachedUser }, // Mock session
        offline: true
      };
    }
  }

  return { authenticated: false, user: null, session: null };
}

// Session monitoring function to handle session expiration gracefully
export function startSessionMonitoring() {
  // Check session every 5 minutes
  setInterval(async () => {
    // Don't check if offline to avoid unnecessary errors
    if (!navigator.onLine) return;

    try {
      const sessionResult = await checkAuthenticationWithRetry(1, 0); // Single attempt, no delay
      if (!sessionResult.authenticated) {
        console.log('Session expired, redirecting to login');
        showNotification(
          'Your session has expired. Please log in again.',
          'warning'
        );
        setTimeout(() => {
          window.location.href = chrome.runtime.getURL(
            'app/pages/auth.html'
          );
        }, 2000);
      }
    } catch (error) {
      console.warn('Session monitoring check failed:', error);
    }
  }, 5 * 60 * 1000); // 5 minutes
}
