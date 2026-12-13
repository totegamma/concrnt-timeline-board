import { useEffect, useRef, useState } from 'react'
import { Api, InMemoryAuthProvider, InMemoryKVS, Socket } from '@concrnt/client'
import { Card, type Post } from './Card'

interface Group {
    id: string
    posts: Post[]
    expires: number
}

interface Body {
    x: number
    y: number
    vx: number
    vy: number
}

const SCHEMA = 'https://schema.concrnt.world/m/'

const params = new URLSearchParams(location.search)
const timeline = params.get('timeline') ?? ''
const host = params.get('host') ?? timeline.split('/')[2] ?? ''
const ttl = Number(params.get('ttl') ?? 60) * 1000
const initial = Number(params.get('initial') ?? 8)
const configured = timeline !== '' && host.includes('.')

function App() {
    const [groups, setGroups] = useState<Group[]>([])
    const groupsRef = useRef<Group[]>([])
    const boardRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (!configured) return

        let disposed = false
        const commit = (next: Group[]) => {
            if (disposed) return
            groupsRef.current = next
            setGroups(next)
        }

        const api = new Api(host, new InMemoryAuthProvider(), new InMemoryKVS())
        const socket = new Socket(api)

        const resolveMedia = (url?: string) =>
            url?.startsWith('ccfs://') ? `https://${host}/api/v2/resolve?uri=${encodeURIComponent(url)}` : url

        const loadPost = async (uri: string): Promise<Post> => {
            const doc = await api.getDocument<any>(uri)
            const entity = await api.getEntity(doc.author)
            const segments = uri.split('/')
            const profile = await api
                .getDocument<any>(
                    `cckv://${doc.author}/concrnt.world/profiles/${segments[4] === 'profiles' ? segments[5] : 'main'}`,
                    entity.value.domain
                )
                .then((d) => d.value)
                .catch(() => undefined)
            const media = doc.value.medias?.[0]
            return {
                uri,
                schema: doc.schema,
                body: doc.value.body ?? '',
                emojis: doc.value.emojis ?? {},
                image: media?.mediaType.startsWith('image/') && !media.flag ? resolveMedia(media.mediaURL) : undefined,
                username: doc.value.profileOverride?.username ?? profile?.username ?? 'anonymous',
                avatar: resolveMedia(doc.value.profileOverride?.avatar ?? profile?.avatar)
            }
        }

        const ingest = async (href: string) => {
            let uri = href
            let doc = await api.getDocument<any>(uri)
            if (doc.schema === SCHEMA + 'reroute.json') {
                uri = doc.value.targetURI
                doc = await api.getDocument<any>(uri)
            }
            if (!['plaintext', 'markdown', 'mfm', 'media', 'reply'].some((s) => doc.schema === `${SCHEMA}${s}.json`)) {
                return
            }

            const expires = Date.now() + ttl
            const shown = groupsRef.current.find((g) => g.posts.some((p) => p.uri === uri))
            if (shown) {
                commit(groupsRef.current.map((g) => (g === shown ? { ...g, expires } : g)))
                return
            }

            const post = await loadPost(uri)
            if (doc.schema !== SCHEMA + 'reply.json') {
                commit([...groupsRef.current, { id: uri, posts: [post], expires }])
                return
            }

            const target: string = doc.value.targetURI
            const parent = groupsRef.current.find((g) => g.posts.some((p) => p.uri === target)) ?? {
                id: target,
                posts: [await loadPost(target)],
                expires
            }
            commit([
                ...groupsRef.current.filter((g) => g !== parent),
                { ...parent, posts: [...parent.posts, post], expires }
            ])
        }

        const seen = new Set<string>()
        let queue = Promise.resolve()
        const enqueue = (href: string) => {
            seen.add(href)
            queue = queue
                .then(() => ingest(href))
                .catch((e) => console.error(e))
                .then(() => new Promise((resolve) => setTimeout(resolve, 300)))
        }

        let opened = false
        socket.addOpenListener(async () => {
            const limit = opened ? Infinity : initial
            opened = true
            const items = (await api.getTimelineRecent([timeline])).filter((item) => item.href && !seen.has(item.href))
            for (const item of items) seen.add(item.href!)
            for (const item of items.slice(0, limit).reverse()) enqueue(item.href!)
        })

        socket.listen([timeline], (event) => {
            if (event.type === 'created') {
                let href = event.uri
                for (;;) {
                    const sd = event.documents?.[href]
                    if (!sd) break
                    const document = JSON.parse(sd.document)
                    if (document.schema !== 'https://schema.concrnt.net/reference.json') break
                    href = document.value.href
                }
                if (!seen.has(href)) enqueue(href)
            }
            if (event.type === 'deleted') {
                commit(
                    groupsRef.current
                        .map((g) => ({ ...g, posts: g.posts.filter((p) => p.uri !== event.uri) }))
                        .filter((g) => g.posts.length > 0)
                )
            }
        })

        const bodies = new WeakMap<Element, Body>()
        let last = performance.now()
        let raf = requestAnimationFrame(function frame(now) {
            const dt = Math.min(now - last, 100) / 1000
            last = now
            const W = window.innerWidth
            const H = window.innerHeight
            const t = Date.now()

            for (const el of boardRef.current!.children as HTMLCollectionOf<HTMLElement>) {
                const w = el.offsetWidth
                const h = el.offsetHeight
                let body = bodies.get(el)
                if (!body) {
                    const angle = (Math.floor(Math.random() * 4) + 0.25 + Math.random() * 0.5) * (Math.PI / 2)
                    body = {
                        x: Math.random() * (W - w),
                        y: Math.random() * (H - h),
                        vx: Math.cos(angle) * W * 0.05,
                        vy: Math.sin(angle) * W * 0.05
                    }
                    bodies.set(el, body)
                    el.style.setProperty('--hue', String(Math.random() * 360))
                }

                body.x += body.vx * dt
                body.y += body.vy * dt
                let bounced = false
                if (body.x < 0 || body.x + w > W) {
                    body.x = Math.max(0, Math.min(body.x, W - w))
                    body.vx = body.x === 0 ? Math.abs(body.vx) : -Math.abs(body.vx)
                    bounced = true
                }
                if (body.y < 0 || body.y + h > H) {
                    body.y = Math.max(0, Math.min(body.y, H - h))
                    body.vy = body.y === 0 ? Math.abs(body.vy) : -Math.abs(body.vy)
                    bounced = true
                }
                if (bounced) el.style.setProperty('--hue', String(Math.random() * 360))

                el.style.transform = `translate(${body.x}px, ${body.y}px)`
                el.style.opacity = String(Math.min(1, (Number(el.dataset.expires) - t) / 1000))
            }

            if (groupsRef.current.some((g) => g.expires < t)) {
                commit(groupsRef.current.filter((g) => g.expires >= t))
            }
            raf = requestAnimationFrame(frame)
        })

        return () => {
            disposed = true
            cancelAnimationFrame(raf)
            socket.dispose()
        }
    }, [])

    if (!configured) {
        return (
            <div className="usage">
                <h1>timeline-board</h1>
                <p>?timeline=cckv://example.com/concrnt.world/communities/xxxx</p>
                <p>host: 接続先サーバー(省略時はタイムラインの URI のドメイン)</p>
                <p>ttl: カードの滞留秒数(既定 60)</p>
                <p>initial: 起動時に出す直近の投稿数(既定 8、最大 16)</p>
            </div>
        )
    }

    return (
        <div className="board" ref={boardRef}>
            {groups.map((group) => (
                <div className="group" key={group.id} data-expires={group.expires}>
                    {group.posts.map((post) => (
                        <Card key={post.uri} post={post} />
                    ))}
                </div>
            ))}
        </div>
    )
}

export default App
