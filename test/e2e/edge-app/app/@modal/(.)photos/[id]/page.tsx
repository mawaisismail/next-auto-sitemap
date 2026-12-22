export function generateStaticParams() {
  return [{ id: '1' }, { id: '2' }]
}

export default async function PhotoModal({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <div>Photo {id} in a modal</div>
}
