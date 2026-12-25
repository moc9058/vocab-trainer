import type { Block } from "../api/leet";

export const linkId = (ref: string) => `leet-evidence-${ref}`;

export default function Display({ block, linkable = true }: { block: Block; linkable?: boolean }) {
  const anchor = (id: string) => linkable ? { id: linkId(id), tabIndex: -1 } : {};
  if (block.kind === "text") return <p {...anchor(block.id)} data-reading-block={linkable || undefined} className="leet-prose">
    {block.label && <strong className="mr-2">{block.label}</strong>}{block.text}
  </p>;
  if (block.kind === "table") return <div className="leet-table" role="region" aria-label={block.label} tabIndex={0}>
    <table {...anchor(block.id)} data-reading-block={linkable || undefined}>
      <caption>{block.label}</caption>
      <thead><tr>{block.columns.map((col, index) => <th key={index} scope="col">{col}</th>)}</tr></thead>
      <tbody>{block.rows.map((row, index) => <tr key={index} {...anchor(row.id)}>
        {row.cells.map((cell, index) => <td key={index} {...anchor(cell.id)}>{cell.text}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
  const nodeName = (id: string) => block.nodes.find(node => node.id === id)?.text ?? id;
  return <figure {...anchor(block.id)} data-reading-block={linkable || undefined}>
    <figcaption>{block.label}</figcaption>
    <p className="leet-prose">{block.equivalent}</p>
    <ul>{block.nodes.map((node, index) => <li key={index} {...anchor(node.id)}>{node.text}</li>)}</ul>
    <ul>{block.edges.map((edge, index) => <li key={index} {...anchor(edge.id)}>
      {nodeName(edge.from)} → {nodeName(edge.to)} · {edge.text}
    </li>)}</ul>
  </figure>;
}
