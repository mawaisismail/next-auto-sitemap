export function getStaticPaths({ locales }: { locales: string[] }) {
  return {
    paths: locales.flatMap((locale) => [
      { params: { slug: 'hello' }, locale },
      { params: { slug: 'world' }, locale },
    ]),
    fallback: false,
  }
}

export function getStaticProps({ params }: { params: { slug: string } }) {
  return { props: { slug: params.slug } }
}

export default function Post({ slug }: { slug: string }) {
  return <h1>{slug}</h1>
}
