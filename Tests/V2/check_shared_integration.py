"""Regression for independent sender namespaces and durable incident aggregation."""
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import sys
from urllib.request import urlopen

root = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(root / 'Raspberry_Pi'), str(root / 'Simulation')]
from transport import Outbox, post
from local import service


def main():
    with TemporaryDirectory() as directory:
        root = Path(directory)
        a = Outbox(root / 'a.sqlite')
        b = Outbox(root / 'b.sqlite')
        try:
            timestamp = datetime.fromtimestamp(1700000000, timezone.utc).isoformat()
            row = dict(id='a'*32, deviceId='FG-01', source='WAV replay', score=.95,
                       status='STARTED', windowEnd=7, updatedAt=timestamp)
            first_id = a.add(row)
            second_id = b.add(dict(row, id='b'*32, source='Microphone'))
            assert first_id != second_id and a.add(row) == first_id
            a.db.close()
            a = Outbox(root / 'a.sqlite')
            assert a.add(row) == first_id
            closing = dict(row, status='ENDED', windowEnd=37,
                           updatedAt=datetime.fromtimestamp(1700000030, timezone.utc).isoformat())
            assert a.add(closing) == f'{int(first_id,16)+1:016x}'
            with service(root, 4237) as endpoint:
                for _, packet in a.pending() + b.pending():
                    post(endpoint, packet)
                    post(endpoint, packet)
                deliveries = json.load(urlopen(endpoint + '/api/deliveries'))['events']
                assert len(deliveries) == 3
            with service(root, 4237) as endpoint:
                incidents = json.load(urlopen(endpoint + '/api/incidents'))['incidents']
                assert len(incidents) == 2
                closed = next(item for item in incidents if item['source'] == 'WAV replay')
                assert closed['status'] == 'ENDED' and closed['deliveries'] == 2
                assert closed['durationSeconds'] == 30
                assert all(item['transport'] == 'SIMULATION' for item in incidents)
            print('PASS sender namespaces, immutable retry IDs, restart and incident aggregation')
        finally:
            a.db.close()
            b.db.close()


if __name__ == '__main__':
    main()
