import * as React from 'react';
import { ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';

import { Item } from '@/components/ui/lists/Item';
import { EmbeddedTerminalPane } from '@/components/terminal/embedded/EmbeddedTerminalPane';
import type { EmbeddedTerminalRendererHandle } from '@/components/sessions/terminal/embeddedTerminalRendererHandle';
import { useMachineTerminalSession } from '@/hooks/machine/useMachineTerminalSession';
import { randomUUID } from '@/platform/randomUUID';
import { useMachine } from '@/sync/domains/state/storage';
import { machineBash } from '@/sync/ops/machines';
import { isMachineOnline } from '@/utils/sessions/machineUtils';
import { t } from '@/text';

type Pane = { target: string; label: string };
type MachineTarget = { machineId: string; serverId: string; cwd: string; online: boolean };

// Use only tmux-generated numeric IDs in the launch command. Display names and
// paths are untrusted terminal metadata and must never become shell arguments.
const targetPattern = /^\$\d+:@\d+\.%\d+$/;

function PaneTerminal({ host, pane, close }: { host: MachineTarget; pane: Pane; close: () => void }) {
    const terminalRef = React.useRef<EmbeddedTerminalRendererHandle | null>(null);
    const [terminalKey] = React.useState(() => 'tmux:' + randomUUID());
    const controller = useMachineTerminalSession({
        ...host,
        machineReachable: host.online,
        machineRpcTargetAvailable: true,
        terminalKey,
        terminalRef,
        initialCommand: `exec tmux attach-session -t '${pane.target}'`,
        closeOnUnmount: true,
    });
    return <EmbeddedTerminalPane title={pane.label} controller={controller} terminalRef={terminalRef}
        showQuickKeys onRequestClose={close} />;
}

export default function MachineTmuxScreen() {
    const { id, serverId } = useLocalSearchParams<{ id: string; serverId: string }>();
    const machine = useMachine(id);
    const cwd = machine?.metadata?.homeDir || '/';
    const online = Boolean(machine && isMachineOnline(machine));
    const [panes, setPanes] = React.useState<Pane[]>([]);
    const [selected, select] = React.useState<Pane | null>(null);
    const [message, setMessage] = React.useState('');
    const [revision, refresh] = React.useReducer((n: number) => n + 1, 0);

    React.useEffect(() => {
        let active = true;
        setPanes([]);
        setMessage('');
        if (!online || !id || !serverId) return;
        const format = '#{session_id}:#{window_id}.#{pane_id}\t#{session_name}:#{window_index}.#{pane_index}  #{pane_current_command}  #{pane_current_path}';
        void machineBash(id, { argv: ['tmux', 'list-panes', '-a', '-F', format] }, cwd, { serverId }).then(result => {
            if (!active) return;
            if (!result.success || result.exitCode !== 0) {
                setMessage(result.stderr?.trim() || 'tmux list-panes failed');
                return;
            }
            const rows: Pane[] = [];
            for (const line of result.stdout.split('\n')) {
                const tab = line.indexOf('\t');
                const target = line.slice(0, tab);
                if (tab > 0 && targetPattern.test(target)) rows.push({ target, label: line.slice(tab + 1) });
            }
            setPanes(rows);
            if (!rows.length) setMessage('No tmux panes');
        });
        return () => { active = false; };
    }, [id, serverId, cwd, online, revision]);

    return <>
        <Stack.Screen options={{ headerTitle: 'tmux' }} />
        {selected
            ? <PaneTerminal key={selected.target} host={{ machineId: id, serverId, cwd, online }}
                pane={selected} close={() => { select(null); refresh(); }} />
            : <ScrollView>
                <Item title="tmux" subtitle={online ? message : t('status.offline')} detail="↻" onPress={refresh} />
                {panes.map(pane => <Item key={pane.target} title={pane.label} subtitle={pane.target}
                    showChevron onPress={() => select(pane)} />)}
            </ScrollView>}
    </>;
}
