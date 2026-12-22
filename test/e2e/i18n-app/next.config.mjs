export default {
  typescript: { ignoreBuildErrors: true },
  basePath: process.env.E2E_BASE_PATH || '',
  trailingSlash: process.env.E2E_TRAILING_SLASH === '1',
  i18n: { locales: ['en', 'de', 'fr'], defaultLocale: 'en' },
}
