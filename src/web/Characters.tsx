import type { Npc, Relationship } from '../shared/types.ts'

export function Characters({ npcs, relationships }: { npcs: Npc[]; relationships: Relationship[] }) {
  return (
    <div className="cast">
      <h3>人物</h3>
      {npcs.length === 0 && <p>还没有遇见其他人。</p>}
      <ul>
        {npcs.map((npc) => (
          <li key={npc.name}>
            {npc.name}（{npc.age} 岁）
            {relationships
              .filter((relationship) => relationship.npcName === npc.name)
              .map((relationship) => (
                <span key={relationship.npcName}> · {relationship.description}</span>
              ))}
          </li>
        ))}
      </ul>
    </div>
  )
}
