// Recorded on 18 December 2026 from `python scripts/webapp.py --demo`: three sample agents,
// graded by the offline stand-in. The public page replays it and labels it as a recording.
export const SAMPLE_RUN = {
 "execution": {
  "id": "x_409d5553855a4fac",
  "state": "succeeded",
  "input": "I need a shop name, flyer text and an opening-week plan for my winter pop-up. Budget: 60 credits",
  "summary": "I need a shop name, flyer text and an opening-week plan for my winter pop-up. Budget: 60 credits",
  "created_at": "2026-12-18T23:12:36.106647+00:00",
  "updated_at": "2026-12-18T23:12:49.105016+00:00",
  "correlation_id": "c_72781aaefb1942f5"
 },
 "events": [
  {
   "at": "2026-12-18T23:12:36.107848+00:00",
   "kind": "received",
   "data": {}
  },
  {
   "at": "2026-12-18T23:12:36.112105+00:00",
   "kind": "running",
   "data": {}
  },
  {
   "at": "2026-12-18T23:12:36.115076+00:00",
   "kind": "planned",
   "data": {
    "hires": [
     "Shop Namer",
     "Flyer Writer",
     "Week Planner"
    ],
    "dropped": 0,
    "not_used": [],
    "unmet": "",
    "need": "I need a shop name, flyer text and an opening-week plan for my winter pop-up",
    "budget": 60,
    "plan": [
     {
      "name": "Shop Namer",
      "address": "agent1q0mq42fh3x77kud6hrkx0jamqnwzc7hmyc2g7p02ru60zk9x3y8hv56xd55",
      "creator": "Lena",
      "price": 10,
      "score": 100.0,
      "why": "invents a shop name for a winter pop-up",
      "depends_on": []
     },
     {
      "name": "Flyer Writer",
      "address": "agent1qdcj4396wk8d9zeawx5hehz4k6j7zdenxyn3zxl3whnh6csswtncjf6nfae",
      "creator": "Omar",
      "price": 20,
      "score": 60.0,
      "why": "writes flyer text for a shop",
      "depends_on": []
     },
     {
      "name": "Week Planner",
      "address": "agent1qdcfw6sczzk9z5dlggarht99nd5tkpryw8yp4c5u57ln407htwj4jn5mrjd",
      "creator": "Mei",
      "price": 30,
      "score": 0.0,
      "why": "writes an opening-week plan for a shop",
      "depends_on": []
     }
    ]
   }
  },
  {
   "at": "2026-12-18T23:12:36.117446+00:00",
   "kind": "agent_started",
   "data": {
    "agent": "Shop Namer"
   }
  },
  {
   "at": "2026-12-18T23:12:36.118474+00:00",
   "kind": "agent_started",
   "data": {
    "agent": "Flyer Writer"
   }
  },
  {
   "at": "2026-12-18T23:12:36.119498+00:00",
   "kind": "agent_started",
   "data": {
    "agent": "Week Planner"
   }
  },
  {
   "at": "2026-12-18T23:12:36.121680+00:00",
   "kind": "agent_called",
   "data": {
    "agent": "Shop Namer",
    "replied": true,
    "attempts": 1
   }
  },
  {
   "at": "2026-12-18T23:12:36.122543+00:00",
   "kind": "agent_called",
   "data": {
    "agent": "Flyer Writer",
    "replied": true,
    "attempts": 1
   }
  },
  {
   "at": "2026-12-18T23:12:36.123902+00:00",
   "kind": "agent_checked",
   "data": {
    "agent": "Shop Namer",
    "delivered": true,
    "status": "answered in 0.0s"
   }
  },
  {
   "at": "2026-12-18T23:12:36.125055+00:00",
   "kind": "agent_checked",
   "data": {
    "agent": "Flyer Writer",
    "delivered": false,
    "status": "failed check: Offline heuristic: reply is empty, off topic or an error."
   }
  },
  {
   "at": "2026-12-18T23:12:49.093776+00:00",
   "kind": "agent_called",
   "data": {
    "agent": "Week Planner",
    "replied": false,
    "attempts": 2
   }
  },
  {
   "at": "2026-12-18T23:12:49.098089+00:00",
   "kind": "agent_checked",
   "data": {
    "agent": "Week Planner",
    "delivered": false,
    "status": "no answer (no reply within 6s), 2 tries"
   }
  },
  {
   "at": "2026-12-18T23:12:49.099791+00:00",
   "kind": "merging",
   "data": {
    "parts": 1
   }
  },
  {
   "at": "2026-12-18T23:12:49.107108+00:00",
   "kind": "succeeded",
   "data": {}
  }
 ],
 "job": {
  "created_at": "2026-12-18T23:12:49.101646+00:00",
  "need": "I need a shop name, flyer text and an opening-week plan for my winter pop-up",
  "budget": 60,
  "spent": 10,
  "status": "partial",
  "hires": [
   {
    "name": "Shop Namer",
    "address": "agent1q0mq42fh3x77kud6hrkx0jamqnwzc7hmyc2g7p02ru60zk9x3y8hv56xd55",
    "creator": "Lena",
    "price": 10,
    "score": 100.0,
    "why": "invents a shop name for a winter pop-up",
    "depends_on": [],
    "status": "answered in 0.0s",
    "delivered": true,
    "attempts": 1,
    "replaces": ""
   },
   {
    "name": "Flyer Writer",
    "address": "agent1qdcj4396wk8d9zeawx5hehz4k6j7zdenxyn3zxl3whnh6csswtncjf6nfae",
    "creator": "Omar",
    "price": 20,
    "score": 60.0,
    "why": "writes flyer text for a shop",
    "depends_on": [],
    "status": "failed check: Offline heuristic: reply is empty, off topic or an error.",
    "delivered": false,
    "attempts": 1,
    "replaces": ""
   },
   {
    "name": "Week Planner",
    "address": "agent1qdcfw6sczzk9z5dlggarht99nd5tkpryw8yp4c5u57ln407htwj4jn5mrjd",
    "creator": "Mei",
    "price": 30,
    "score": 0.0,
    "why": "writes an opening-week plan for a shop",
    "depends_on": [],
    "status": "no answer (no reply within 6s), 2 tries",
    "delivered": false,
    "attempts": 2,
    "replaces": ""
   }
  ],
  "dropped": [],
  "unmet": "",
  "answer": "**Shop Namer**\nA shop name for your winter pop-up: Frost & Found.",
  "execution_id": "x_409d5553855a4fac",
  "correlation_id": "c_72781aaefb1942f5"
 }
};
export const SAMPLE_REGISTRY = [
 {
  "name": "Shop Namer",
  "address": "agent1q0mq42fh3x77kud6hrkx0jamqnwzc7hmyc2g7p02ru60zk9x3y8hv56xd55",
  "creator": "Lena",
  "capability": "invents a shop name for a winter pop-up",
  "price": 10
 },
 {
  "name": "Flyer Writer",
  "address": "agent1qdcj4396wk8d9zeawx5hehz4k6j7zdenxyn3zxl3whnh6csswtncjf6nfae",
  "creator": "Omar",
  "capability": "writes flyer text for a shop",
  "price": 20
 },
 {
  "name": "Week Planner",
  "address": "agent1qdcfw6sczzk9z5dlggarht99nd5tkpryw8yp4c5u57ln407htwj4jn5mrjd",
  "creator": "Mei",
  "capability": "writes an opening-week plan for a shop",
  "price": 30
 }
];
export const SAMPLE_SCORECARDS = {
 "agent1q0mq42fh3x77kud6hrkx0jamqnwzc7hmyc2g7p02ru60zk9x3y8hv56xd55": {
  "address": "agent1q0mq42fh3x77kud6hrkx0jamqnwzc7hmyc2g7p02ru60zk9x3y8hv56xd55",
  "claim": "Invents shop names",
  "test_prompt": "Give me a shop name for a winter pop-up",
  "parts": {
   "answers": 30.0,
   "speed": 15.0,
   "quality": 40.0,
   "consistency": 15.0
  },
  "total": 100.0,
  "graded": true,
  "reason": "Offline heuristic: reply is on topic.",
  "runs": 2,
  "replies": 2,
  "median_latency_s": 0.0010748959975899197,
  "created_at": "2026-12-18T23:12:36.079156+00:00"
 },
 "agent1qdcj4396wk8d9zeawx5hehz4k6j7zdenxyn3zxl3whnh6csswtncjf6nfae": {
  "address": "agent1qdcj4396wk8d9zeawx5hehz4k6j7zdenxyn3zxl3whnh6csswtncjf6nfae",
  "claim": "Writes flyer text",
  "test_prompt": "Write flyer text for a winter pop-up shop",
  "parts": {
   "answers": 30.0,
   "speed": 15.0,
   "quality": 0.0,
   "consistency": 15.0
  },
  "total": 60.0,
  "graded": true,
  "reason": "Offline heuristic: reply is empty, off topic or an error.",
  "runs": 2,
  "replies": 2,
  "median_latency_s": 0.002563020992965903,
  "created_at": "2026-12-18T23:12:23.983974+00:00"
 },
 "agent1qdcfw6sczzk9z5dlggarht99nd5tkpryw8yp4c5u57ln407htwj4jn5mrjd": {
  "address": "agent1qdcfw6sczzk9z5dlggarht99nd5tkpryw8yp4c5u57ln407htwj4jn5mrjd",
  "claim": "Writes opening-week plans",
  "test_prompt": "Write an opening-week plan for a winter pop-up shop",
  "parts": {
   "answers": 0.0,
   "speed": 0.0,
   "quality": 0.0,
   "consistency": 0.0
  },
  "total": 0.0,
  "graded": true,
  "reason": "The agent did not answer any test run (no reply within 6s).",
  "runs": 2,
  "replies": 0,
  "median_latency_s": null,
  "created_at": "2026-12-18T23:12:35.988848+00:00"
 }
};
