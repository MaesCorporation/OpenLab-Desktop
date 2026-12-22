import type { Agent, AgentDetail, AgentTrial, AIModel, MCPServer, Project, Skill } from '../../../../types';
import type { TabProps } from '../shared';

/** What every section of the page receives. */
export interface SectionProps extends TabProps {
  /** '' for an agent that is not created yet. */
  agentId: string;
  agent: Agent | undefined;
  agents: Agent[];
  models: AIModel[];
  projects: Project[];
  skills: Skill[];
  servers: MCPServer[];
  /** Moves when something changed elsewhere. */
  stamp: number;
  /** Something is written and not saved. */
  dirty: boolean;
  trial: AgentTrial | null;
  testing: boolean;
  onTest: (prompt?: string) => void;
  onStop: () => void;
  /** A trial of this agent with one more skill, closed box and nothing kept. */
  onTrySkill: (id: string, prompt: string) => Promise<AgentTrial>;
  /** Taken from the server again, for what is changed outside the form. */
  onTaken: (d: AgentDetail) => void;
  onRestored: () => void;
  onOpenBlocks: () => void;
  onOpenSkills: () => void;
  onOpenChannels: () => void;
  onUpdateSkills: (s: Skill[]) => void;
  onUpdateServers: (s: MCPServer[]) => void;
}
