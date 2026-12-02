// Versão atualmente publicada. Sem cache, para o navegador sempre comparar com a versão mais recente.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { version: process.env.VERCEL_GIT_COMMIT_SHA || "" },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
