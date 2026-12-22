export function generateStaticParams() {
  return [{ slug: 'one' }, { slug: 'two' }]
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return { title: `Draft ${slug}`, robots: slug === 'one' ? { index: false } : undefined }
}

export default async function Draft({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return <h1>Draft {slug}</h1>
}
