import * as lambda from 'aws-cdk-lib/aws-lambda';

export const edgeRuntime = lambda.Runtime.NODEJS_22_X;
export const latestRuntime = lambda.Runtime.NODEJS_LATEST;
