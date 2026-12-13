import { CfmRenderer, type EmojiLite } from './CfmRenderer'
import { MfmRenderer } from './MfmRenderer'

export interface Post {
    uri: string
    schema: string
    body: string
    emojis: Record<string, EmojiLite>
    image?: string
    username: string
    avatar?: string
}

export const Card = ({ post }: { post: Post }) => {
    return (
        <div className="card">
            <div className="author">
                {post.avatar ? <img className="avatar" src={post.avatar} /> : <div className="avatar" />}
                <span>{post.username}</span>
            </div>
            {post.schema.endsWith('/plaintext.json') ? (
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{post.body}</div>
            ) : post.schema.endsWith('/mfm.json') ? (
                <MfmRenderer messagebody={post.body} emojiDict={post.emojis} />
            ) : (
                <CfmRenderer messagebody={post.body} emojiDict={post.emojis} />
            )}
            {post.image && <img className="media" src={post.image} />}
        </div>
    )
}
