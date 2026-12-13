import { type ReactNode, createElement, useMemo } from 'react'
import cfm from '@concrnt/cfm'

export interface EmojiLite {
    imageURL?: string
    animURL?: string
}

interface RenderAstProps {
    ast: any
    emojis: Record<string, EmojiLite>
}

const RenderAst = ({ ast, emojis }: RenderAstProps): ReactNode => {
    if (Array.isArray(ast)) {
        return (
            <>
                {ast.map((node: any, i: number) => (
                    <RenderAst key={i} ast={node} emojis={emojis} />
                ))}
            </>
        )
    }

    if (!ast) return <>null</>
    switch (ast.type) {
        case 'newline':
            return <br />
        case 'Line':
            return (
                <>
                    <RenderAst ast={ast.body} emojis={emojis} />
                    <br />
                </>
            )
        case 'Text':
            return ast.body
        case 'Marquee':
            return <RenderAst ast={ast.body} emojis={emojis} />
        case 'Italic':
            return (
                <i>
                    <RenderAst ast={ast.body} emojis={emojis} />
                </i>
            )
        case 'Bold':
            return (
                <b>
                    <RenderAst ast={ast.body} emojis={emojis} />
                </b>
            )
        case 'Strike':
            return (
                <s>
                    <RenderAst ast={ast.body} emojis={emojis} />
                </s>
            )
        case 'URL':
            return <a href={ast.body}>{ast.alt || ast.body}</a>
        case 'Timeline':
            return <span>#{ast.body}</span>
        case 'Spoiler':
            return (
                <span style={{ color: 'transparent', backgroundColor: 'var(--text)' }}>
                    <RenderAst ast={ast.body} emojis={emojis} />
                </span>
            )
        case 'Quote':
            return (
                <blockquote style={{ margin: 0, paddingLeft: '1rem', borderLeft: '4px solid var(--divider)' }}>
                    <RenderAst ast={ast.body} emojis={emojis} />
                </blockquote>
            )
        case 'Tag':
            if (ast.body.match(/[0-9a-fA-F]{6}$/)) {
                return (
                    <>
                        <span>{ast.body}</span>
                        <span
                            style={{
                                backgroundColor: '#' + ast.body,
                                width: '1em',
                                height: '1em',
                                display: 'inline-block',
                                marginLeft: '0.25em',
                                borderRadius: '0.2em',
                                border: '1px solid var(--divider)',
                                verticalAlign: '-0.1em'
                            }}
                        />
                    </>
                )
            }
            return <span>#{ast.body}</span>
        case 'Mention':
            return <span>@{ast.body}</span>
        case 'Emoji': {
            const emoji = emojis[ast.body]
            return emoji ? (
                <img
                    src={emoji.imageURL}
                    style={{
                        height: '1.25em',
                        verticalAlign: '-0.45em',
                        marginBottom: '4px'
                    }}
                />
            ) : (
                <span>:{ast.body}:</span>
            )
        }
        case 'Details':
            return (
                <details>
                    <summary>{ast.summary.body}</summary>
                    <RenderAst ast={ast.body} emojis={emojis} />
                </details>
            )
        case 'InlineCode':
            return (
                <span
                    style={{
                        fontFamily: 'Source Code Pro, monospace',
                        backgroundColor: 'rgb(from currentColor r g b / 0.08)',
                        borderRadius: 1,
                        border: '0.5px solid var(--divider)',
                        padding: '0 0.5rem',
                        margin: '0 0.2rem'
                    }}
                >
                    {ast.body}
                </span>
            )
        case 'Image':
            return <img src={ast.url} alt={ast.alt} style={{ maxHeight: '20vh', borderRadius: '8px', maxWidth: '100%' }} />
        case 'CodeBlock':
            return <pre>{ast.body}</pre>
        case 'EmojiPack':
            return <span>[Emoji Pack: {ast.body}]</span>
        case 'Heading':
            return createElement(`h${ast.level}`, null, <RenderAst ast={ast.body} emojis={emojis} />)
        default:
            return <>unknown ast type: {ast.type}</>
    }
}

export interface CfmRendererProps {
    messagebody: string
    emojiDict: Record<string, EmojiLite>
}

export const CfmRenderer = (props: CfmRendererProps): ReactNode => {
    const ast = useMemo(() => {
        if (props.messagebody === '') {
            return []
        }
        try {
            return cfm.parse(props.messagebody)
        } catch (e) {
            console.error(e)
            return [
                {
                    type: 'Text',
                    body: props.messagebody
                },
                {
                    type: 'Text',
                    body: 'error: ' + JSON.stringify(e)
                }
            ]
        }
    }, [props.messagebody])

    return (
        <div
            style={{
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word'
            }}
        >
            <RenderAst ast={ast} emojis={props.emojiDict} />
        </div>
    )
}
