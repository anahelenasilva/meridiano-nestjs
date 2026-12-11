export function extractVideoId(url: string): string | null {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname.replace('www.', '').replace('m.', '');

    if (hostname === 'youtube.com' && urlObj.pathname === '/watch') {
      return urlObj.searchParams.get('v');
    }

    if (hostname === 'youtu.be') {
      return urlObj.pathname.slice(1).split('?')[0];
    }

    if (
      hostname === 'youtube.com' &&
      (urlObj.pathname.startsWith('/embed/') ||
        urlObj.pathname.startsWith('/v/'))
    ) {
      const pathParts = urlObj.pathname.split('/');
      return pathParts[2] || null;
    }

    return null;
  } catch (error) {
    console.error('Error extracting video ID:', error);
    console.error('URL:', url);
    return null;
  }
}
