import Head from 'next/head'

export default function Private() {
  return (
    <>
      <Head>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <h1>Private</h1>
    </>
  )
}
