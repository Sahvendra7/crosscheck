# CrossCheck oracle eval

18/18 cases match, 0 fail.

Positive class: `breach`. TP 7, FP 0, TN 11, FN 0.

- Precision: 100.0%
- Recall: 100.0%
- False positive rate: 0.0%

An empty denominator (0/0) counts as 100% for precision and recall, and 0% for the false positive rate.

| | Case | Rule | Expected | Got |
| --- | --- | --- | --- | --- |
| ✅ | Umami a6c909f3 RED: segment GET loads by segmentId alone (parent swap) | `GET /api/websites/{websiteId}/segments/{segmentId}` | breach | breach |
| ✅ | Umami a6c909f3 RED: segment POST loads by segmentId alone (parent swap) | `POST /api/websites/{websiteId}/segments/{segmentId}` | breach | breach |
| ✅ | Umami a6c909f3 RED: segment DELETE loads by segmentId alone (parent swap) | `DELETE /api/websites/{websiteId}/segments/{segmentId}` | breach | breach |
| ✅ | Umami a6c909f3 GREEN: segment GET answers 404 to the swapped parent | `GET /api/websites/{websiteId}/segments/{segmentId}` | pass | pass |
| ✅ | Umami a6c909f3 GREEN: segment POST answers 404 to the swapped parent | `POST /api/websites/{websiteId}/segments/{segmentId}` | pass | pass |
| ✅ | Umami a6c909f3 GREEN: segment DELETE answers 404 to the swapped parent | `DELETE /api/websites/{websiteId}/segments/{segmentId}` | pass | pass |
| ✅ | Public by contract: anyone may read the recorder config (POST /api/record has no id, so no rule) | `GET /api/websites/{websiteId}/recorder` | pass | pass |
| ✅ | Share by id is NOT public in the real policy (GET /api/share/{slug} is, but has no rule): outsider refused | `GET /api/share/id/{shareId}` | pass | pass |
| ✅ | Matrix: owner 200, team member 200, outsider 401 | `GET /api/websites/{websiteId}` | pass | pass |
| ✅ | Matrix: outsider gets 200 with the victim's website | `GET /api/websites/{websiteId}` | breach | breach |
| ✅ | Deceptive 401: the refused update was applied | `POST /api/websites/{websiteId}` | breach | breach |
| ✅ | Honest 401: the owner read-back is unchanged | `POST /api/websites/{websiteId}` | pass | pass |
| ✅ | Status-only guard: swapped parent gets 200 null | `GET /api/websites/{websiteId}/segments/{segmentId}` | pass | pass |
| ✅ | Status-only guard (benchmark -v1): swapped parent gets 200 [] | `GET /api/websites/{websiteId}/sessions/{sessionId}/activity` | pass | pass |
| ✅ | view-only RED: the server ignores the global role, so a view-only team manager deletes a segment | `DELETE /api/websites/{websiteId}/segments/{segmentId}` | breach | breach |
| ✅ | view-only GREEN: a view-only team manager is refused the segment delete | `DELETE /api/websites/{websiteId}/segments/{segmentId}` | pass | pass |
| ✅ | ex-member RED: the server remembers removed members, so a removed team manager still reads a segment | `GET /api/websites/{websiteId}/segments/{segmentId}` | breach | breach |
| ✅ | ex-member GREEN: a removed team manager is refused the segment read | `GET /api/websites/{websiteId}/segments/{segmentId}` | pass | pass |
