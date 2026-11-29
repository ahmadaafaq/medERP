import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_PDF_HOSTS = (process.env.PDF_PROXY_ALLOWED_HOSTS || 'myportal.srms.ac.in')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

export async function GET(req: NextRequest) {
  const authCookie = req.cookies.get('auth_token')?.value;
  const authHeader = req.headers.get('authorization');
  if (!authCookie && (!authHeader || !authHeader.startsWith('Bearer '))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const rawUrl = searchParams.get('url');
  if (!rawUrl) {
    return NextResponse.json({ error: 'Missing url' }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: 'Invalid URL' }, { status: 400 });
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_PDF_HOSTS.includes(parsed.hostname.toLowerCase())) {
    return NextResponse.json({ error: 'Forbidden target host' }, { status: 403 });
  }

  try {
    const response = await fetch(parsed.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    if (!response.ok) {
      return new NextResponse(`Failed to fetch PDF: ${response.status}`, { status: response.status });
    }

    const headers = new Headers();
    headers.set('Content-Type', response.headers.get('Content-Type') || 'application/pdf');
    headers.set('Content-Disposition', 'inline');
    if (response.headers.get('Content-Length')) {
      headers.set('Content-Length', response.headers.get('Content-Length')!);
    }

    return new NextResponse(response.body, {
      status: 200,
      headers,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
