import React, { useState } from 'react';
import { Text } from 'react-native';
import { Button, Panel, Field, useAction, ui } from '../../components/shared/Panel';
import useSalonForm from '../../hooks/useSalonForm';
import { policyProblem, saveBreakPolicy } from '../../services/breakPolicyService';
import SalonPicker from './SalonPicker';
import useOwnerSalonStore, { activeSalonId } from '../../store/useOwnerSalonStore';

export { policyProblem, saveBreakPolicy };

export default function BreakPolicyPanel({ token, onClose }) {
  const branchId = useOwnerSalonStore(activeSalonId);
  const ready = useOwnerSalonStore(state => state.loaded && !state.loading);
  return <BreakLimits key={branchId} branchId={branchId} token={token} ready={ready} onClose={onClose} />;
}

function BreakLimits({ branchId, token, ready, onClose }) {
  const [daily, setDaily] = useState('');
  const [shortest, setShortest] = useState('');
  const [saved, setSaved] = useState('');
  const action = useAction();
  const problem = policyProblem(daily.trim(), shortest.trim());

  useSalonForm({ dirty: !!(daily || shortest) && !saved, busy: action.busy, close: onClose });

  const save = () => action.run(async () => {
    setSaved('');
    await saveBreakPolicy(token, branchId, daily.trim(), shortest.trim());
    setSaved('Break limits saved.');
  });

  return (
    <Panel title="Barber break limits" onClose={onClose} busy={action.busy}>
        <SalonPicker disabled={action.busy} />
        {branchId && ready ? <>
          <Text style={ui.muted}>Enter both limits in minutes. Each break can last up to 60 minutes.</Text>
          <Text style={ui.text}>Daily limit per barber</Text>
          <Field placeholder="Break minutes per barber per day" value={daily} onChangeText={v => { setDaily(v); setSaved(''); action.setError(''); }}
            keyboardType="number-pad" maxLength={3} editable={!action.busy} />
          <Text style={ui.text}>Minimum break length</Text>
          <Field placeholder="Shortest break in minutes" value={shortest} onChangeText={v => { setShortest(v); setSaved(''); action.setError(''); }}
            keyboardType="number-pad" maxLength={2} editable={!action.busy} />
          {(daily || shortest) && problem ? <Text style={ui.muted}>{problem}</Text> : null}
          <Button title={action.busy ? 'Saving...' : 'Save limits'} disabled={action.busy || !!problem} onPress={save} />
        </> : null}
      {action.error ? <Text style={ui.error}>{action.error}</Text> : null}
      {saved ? <Text style={ui.gold}>{saved}</Text> : null}
    </Panel>
  );
}
