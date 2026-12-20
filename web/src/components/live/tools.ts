// The icon and the name of each tool an activity line shows, for the activity list and the step area.
import type { IconName } from '../base/icons';
import type { Tool } from '../../model/activity';

export const TOOL_ICON: Record<Tool, IconName> = { Read: 'Read', Bash: 'Bash', Edit: 'Edit', thinking: 'agent', factory: 'factory', other: 'agent' };
export const TOOL_NAME: Record<Tool, string> = { Read: 'Read', Bash: 'Bash', Edit: 'Edit', thinking: 'thinking', factory: 'factory', other: 'other tool' };
