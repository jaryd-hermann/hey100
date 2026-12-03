import React from 'react';

import { Board } from '@/features/bounties/Board';
import { BountyGate } from '@/features/bounties/parts';

export default function BountiesRoute() {
  return (
    <BountyGate>
      <Board />
    </BountyGate>
  );
}
