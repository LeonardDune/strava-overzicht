const TOKEN_KEY = 'strava_access_token';

/**
 * Retrieves the Strava access token.
 *
 * On the OAuth redirect the token arrives in the URL query string. Leaving it
 * there leaks it into browser history, server logs and referer headers, so we
 * move it into sessionStorage and strip it from the address bar. Subsequent
 * loads read it back from sessionStorage.
 */
export function getAccessToken(): string | null {
    const params = new URLSearchParams(window.location.search);
    const tokenFromUrl = params.get('token');

    if (tokenFromUrl) {
        sessionStorage.setItem(TOKEN_KEY, tokenFromUrl);
        params.delete('token');
        const query = params.toString();
        const cleanUrl = window.location.pathname + (query ? `?${query}` : '') + window.location.hash;
        window.history.replaceState({}, document.title, cleanUrl);
        return tokenFromUrl;
    }

    return sessionStorage.getItem(TOKEN_KEY);
}

export function clearAccessToken(): void {
    sessionStorage.removeItem(TOKEN_KEY);
}
