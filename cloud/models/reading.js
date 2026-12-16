// models/reading.js: sensor readings live in DynamoDB, because the project requires
// the AWS IoT rule to store them there. Each item: deviceId (partition key), ts (sort key), temp, hum, mode, fan, out, tempMax, humMax
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, QueryCommand } = require("@aws-sdk/lib-dynamodb");

// Lambda sets AWS_REGION itself; locally we default to the team's region
const dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || "us-east-2" }));

// Newest readings first for one station
exports.latest = async function (deviceId, limit = 1) {
  const result = await dynamo.send(new QueryCommand({
    TableName: "Readings",
    KeyConditionExpression: "deviceId = :d",
    ExpressionAttributeValues: { ":d": deviceId },
    ScanIndexForward: false,   // newest first
    Limit: limit,
  }));
  return result.Items;
};
