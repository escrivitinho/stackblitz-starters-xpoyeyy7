/** @type {import('next').NextConfig} */
const nextConfig = {
  // Versão embutida no código do navegador; comparada com a versão publicada para avisar quando há atualização.
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.VERCEL_GIT_COMMIT_SHA || "",
  },
};

module.exports = nextConfig;
